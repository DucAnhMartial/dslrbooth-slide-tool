/**
 * OPS-04 — one consistent backup of the Extension Service database.
 *
 *   npm run db:backup
 *
 * Destination, retention and source come from BACKUP_DEST_DIR,
 * BACKUP_KEEP_COUNT and BACKUP_SOURCE_PATH (src/config.ts). Every failing step
 * exits non-zero with one line that starts with the step's name; nothing exits
 * 0 before it has observed its own result.
 *
 * Why this is not `cp`, and why `integrity_check` is not enough
 * -------------------------------------------------------------
 * The database runs in WAL mode, so the newest rows can live only in the
 * -wal file. Measured on this host on 2026-10-04: the .sqlite was 155648 bytes
 * and the -wal 4120032 bytes, not checkpointed. A `cp` of the .sqlite alone
 * read back registration = 159 / queue_job = 153 / queued = 69, against the
 * truth of 225 / 220 / 136 — and `PRAGMA integrity_check` returned `ok` on that
 * truncated copy. A backup that silently drops a third of the guests passes the
 * integrity check, so the row-count comparison (step 8) is the only thing here
 * that catches a lost WAL. Do not remove it to make the script shorter.
 *
 * Why VACUUM INTO and not db.backup()
 * -----------------------------------
 * Both produce the same logical content. VACUUM INTO's output has
 * journal_mode = delete: ONE file, no -wal/-shm sidecar. db.backup() keeps
 * journal_mode = wal, so the restored copy sprouts sidecars of its own. A
 * backup that is a single file cannot be lost by half.
 *
 * Why this does not go through LocalStore
 * ---------------------------------------
 * Audit §8.7 calls "all SQL in one class, one file" the project's largest
 * asset, and this script deliberately steps outside it. The LocalStore
 * constructor opens the database READ-WRITE and then runs bootstrap(),
 * migrate() and createIndexes(). On the production database, opening it
 * read-write checkpoints the 4.0 MB WAL into the main file: a real mutation of
 * the only source of truth (D-06). `VACUUM INTO` on a { readonly: true }
 * connection is not business SQL, it is an operational command on a connection
 * LocalStore by design cannot open.
 *
 * What it never logs
 * ------------------
 * Only COUNT(*) aggregates, the same rule src/ops/healthRoute.ts imposes on
 * itself. event_photo.photo_url is a capability URL (fotoshare.co/i/<8 chars>);
 * a log line carrying one would publish a guest's photo to anyone who can read
 * mirror-request/logs/.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { loadBackupConfig } from '../src/config';

export const BACKUP_TABLES = [
  'registration',
  'queue_job',
  'processed_id',
  'notification_record',
  'event_photo',
  'pending_print',
] as const;

export type RowCounts = Record<(typeof BACKUP_TABLES)[number], number>;

export interface BackupOptions {
  /** The database to back up. Opened { readonly: true } and never otherwise. */
  sourcePath: string;
  /** Where backups are written. Must be outside the repository. */
  destDir: string;
  /** How many backups rotation keeps. */
  keepCount: number;
}

export interface BackupResult {
  /** Absolute path of the backup that was just written. */
  backupPath: string;
  name: string;
  bytes: number;
  rows: RowCounts;
  sourceDev: number;
  destDev: number;
  /** Backups rotation deleted in this run, and how many remain. */
  rotated: number;
  remaining: number;
}

/** A failed step. `step` is the first token of the line the script prints. */
export class BackupError extends Error {
  constructor(
    public readonly step: string,
    message: string,
  ) {
    super(message);
    this.name = 'BackupError';
  }
}

// scripts/ -> mirror-request/ -> repository root.
const REPO_ROOT = path.resolve(__dirname, '..', '..');

function countRows(db: Database.Database): RowCounts {
  const rows = {} as RowCounts;
  for (const table of BACKUP_TABLES) {
    // Table names come from the constant above, never from input.
    rows[table] = (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  }
  return rows;
}

function permBits(p: string): number {
  return fs.statSync(p).mode & 0o777;
}

export function runBackup(opts: BackupOptions, log: (line: string) => void = (line) => process.stdout.write(`${line}\n`)): BackupResult {
  // Step 1 — the destination must not be inside the repository. A backup holds
  // real guest PII; one inside the tree is one `git add .` from git history,
  // which cannot be undone. (It also covers the old data/backups directory, which
  // a Phase 13 gate counts file by file.)
  const dest = path.resolve(opts.destDir);
  const rel = path.relative(REPO_ROOT, dest);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
    throw new BackupError(
      'DEST_INSIDE_REPO',
      `${dest} is inside the repository (${REPO_ROOT}); set BACKUP_DEST_DIR to a path outside it`,
    );
  }

  // Step 2 — the directory is private. mkdirSync does not fix the mode of a
  // directory that already exists, so check it and correct it.
  try {
    fs.mkdirSync(dest, { recursive: true, mode: 0o700 });
  } catch (err) {
    throw new BackupError('DEST_MKDIR', `cannot create ${dest}: ${(err as Error).message}`);
  }
  if (permBits(dest) !== 0o700) {
    fs.chmodSync(dest, 0o700);
    if (permBits(dest) !== 0o700) {
      throw new BackupError('DEST_MODE', `${dest} is mode ${permBits(dest).toString(8)}, expected 700`);
    }
  }

  // Step 3 — open the source READ-ONLY and take this run's manifest.
  let source: Database.Database;
  try {
    source = new Database(opts.sourcePath, { readonly: true, fileMustExist: true });
  } catch (err) {
    throw new BackupError('SOURCE_OPEN', `cannot open ${opts.sourcePath} read-only: ${(err as Error).message}`);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const name = `extension-service.${stamp}.sqlite`;
  const finalPath = path.join(dest, name);
  const partialPath = `${finalPath}.partial`;
  const manifestPath = path.join(dest, `extension-service.${stamp}.manifest.json`);

  let rows: RowCounts;
  let sourceJournalMode: string;
  let sourceSynchronous: number;

  // Step 4 — umask 077 BEFORE SQLite creates the destination file. SQLite opens
  // with open(..., 0666), so the mode is 0666 & ~umask; under 077 that is 0600
  // at creation, with no window in which the file is group/world readable and
  // no chmod afterwards (D-02). Measured on this host: the same command gave
  // 644 under umask 0022 and 600 under 077.
  const previousMask = process.umask(0o077);
  try {
    try {
      rows = countRows(source);
      sourceJournalMode = String(source.pragma('journal_mode', { simple: true }));
      sourceSynchronous = Number(source.pragma('synchronous', { simple: true }));
    } catch (err) {
      throw new BackupError('SOURCE_COUNT', `cannot read the source tables: ${(err as Error).message}`);
    }

    // Step 5 — never overwrite. A second run lands on a different name because
    // the stamp has millisecond resolution; a collision is an error, not a
    // reason to clobber a backup.
    for (const p of [partialPath, finalPath, manifestPath]) {
      if (fs.existsSync(p)) {
        throw new BackupError('DEST_EXISTS', `${p} already exists; refusing to overwrite`);
      }
    }

    // Step 6 — write to <name>.partial, rename only after verification. A run
    // killed mid-VACUUM leaves one .partial, which rotation never counts and a
    // restore never picks.
    try {
      source.prepare('VACUUM INTO ?').run(partialPath);
    } catch (err) {
      throw new BackupError('VACUUM_INTO', `VACUUM INTO failed: ${(err as Error).message}`);
    }
  } finally {
    // Step 7 — the source connection is closed and the umask restored on every
    // path, including a failure.
    source.close();
    process.umask(previousMask);
  }

  // fsync before anything makes the file look finished.
  const fd = fs.openSync(partialPath, 'r');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }

  // Step 8 — verify the copy with a fresh read-only connection. integrity_check
  // is necessary but not sufficient (see the header): the row counts must match
  // what the source reported just before the copy.
  let copy: Database.Database;
  try {
    copy = new Database(partialPath, { readonly: true, fileMustExist: true });
  } catch (err) {
    throw new BackupError('VERIFY_OPEN', `cannot open the new backup: ${(err as Error).message}`);
  }
  try {
    const integrity = copy.pragma('integrity_check') as Array<{ integrity_check: string }>;
    if (!(integrity.length === 1 && integrity[0].integrity_check === 'ok')) {
      throw new BackupError('VERIFY_INTEGRITY', `integrity_check returned ${JSON.stringify(integrity)}`);
    }
    const copied = countRows(copy);
    const mismatched = BACKUP_TABLES.filter((t) => copied[t] !== rows[t]).map(
      (t) => `${t}: source=${rows[t]} backup=${copied[t]}`,
    );
    if (mismatched.length > 0) {
      throw new BackupError('VERIFY_ROWS', mismatched.join('; '));
    }
  } finally {
    copy.close();
  }

  // Step 9 — the manifest is written before the rename, so a .sqlite that
  // exists is always one that was verified and has its manifest. Mode 600 is
  // passed at creation (the umask is already restored here).
  const bytes = fs.statSync(partialPath).size;
  const sourceDev = fs.statSync(opts.sourcePath).dev;
  const destDev = fs.statSync(dest).dev;
  const manifest = {
    source: opts.sourcePath,
    sourceDev,
    destDev,
    takenAt: new Date().toISOString(),
    bytes,
    sourceJournalMode,
    sourceSynchronous,
    rows,
  };
  try {
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    fs.renameSync(partialPath, finalPath);
  } catch (err) {
    throw new BackupError('MANIFEST_WRITE', `cannot finish ${name}: ${(err as Error).message}`);
  }

  // Step 10 — say plainly whether the backup shares a disk with the database.
  // Same device is an observation to report, not a script failure: the
  // "another disk or host" half of OPS-04 is an operator decision (D-08).
  if (sourceDev === destDev) {
    log(
      `BACKUP_SAME_DEVICE source st_dev=${sourceDev} dest st_dev=${destDev}: the destination is on the same ` +
        'disk as the database, so the "another disk or host" half of OPS-04 is NOT met',
    );
  } else {
    log(`BACKUP_OFF_DEVICE source st_dev=${sourceDev} dest st_dev=${destDev}`);
  }

  // Step 11.
  log(`BACKUP_OK ${finalPath} ${bytes}`);

  // Step 12 — rotation.
  const { removed, remaining } = rotate(dest, opts.keepCount);
  log(`BACKUP_ROTATED ${removed} ${remaining}`);

  // Step 13 — restore drill, on EVERY run. The audit's finding (C3) was never
  // "there is no file", it was "nobody has tried to restore it". A drill that
  // only runs in CI does not run at 3 a.m. on the day of an event, so it runs
  // once per backup cycle: copy the newest backup somewhere else, open the
  // copy, compare its row counts with the manifest written for that very
  // backup.
  restoreDrill(finalPath, manifestPath);
  log(`RESTORE_DRILL_OK ${name}`);

  return { backupPath: finalPath, name, bytes, rows, sourceDev, destDev, rotated: removed, remaining };
}

const BACKUP_NAME = /^extension-service\..*\.sqlite$/;

/**
 * Keeps the newest `keepCount` backups. Only names matching BACKUP_NAME are
 * listed, so a `.partial` (an interrupted run) and a `.manifest.json` are never
 * counted and a `.partial` is never deleted. Names carry an ISO timestamp, so
 * sorting by name is sorting by time.
 */
function rotate(dest: string, keepCount: number): { removed: number; remaining: number } {
  try {
    const entries = fs.readdirSync(dest);
    const backups = entries.filter((n) => BACKUP_NAME.test(n)).sort();
    const excess = backups.slice(0, Math.max(0, backups.length - keepCount));
    for (const name of excess) {
      fs.rmSync(path.join(dest, name));
      fs.rmSync(path.join(dest, name.replace(/\.sqlite$/, '.manifest.json')), { force: true });
    }

    // A manifest with no backup is what a crash between "manifest written" and
    // "renamed into place" leaves behind. It is only swept when neither the
    // backup nor its .partial exists, so a concurrent run's manifest is safe.
    for (const name of entries.filter((n) => n.endsWith('.manifest.json'))) {
      const base = name.replace(/\.manifest\.json$/, '.sqlite');
      if (!entries.includes(base) && !entries.includes(`${base}.partial`)) {
        fs.rmSync(path.join(dest, name), { force: true });
      }
    }
    return { removed: excess.length, remaining: backups.length - excess.length };
  } catch (err) {
    throw new BackupError('ROTATION', `rotation failed: ${(err as Error).message}`);
  }
}

/**
 * Copies `backupPath` into a fresh private temp directory, reopens the copy
 * read-only and compares its row counts with `manifestPath`. The directory is
 * removed in `finally`, even when the comparison fails: it holds a full copy of
 * real guest data and must not be left behind in /tmp.
 */
function restoreDrill(backupPath: string, manifestPath: string): void {
  let dir: string | undefined;
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as { rows: RowCounts };
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-drill-'));
    fs.chmodSync(dir, 0o700);
    const restored = path.join(dir, 'restored.sqlite');
    fs.copyFileSync(backupPath, restored);

    const db = new Database(restored, { readonly: true, fileMustExist: true });
    let restoredRows: RowCounts;
    try {
      restoredRows = countRows(db);
    } finally {
      db.close();
    }
    const mismatched = BACKUP_TABLES.filter((t) => restoredRows[t] !== manifest.rows[t]).map(
      (t) => `${t}: manifest=${manifest.rows[t]} restored=${restoredRows[t]}`,
    );
    if (mismatched.length > 0) {
      throw new BackupError('RESTORE_DRILL', mismatched.join('; '));
    }
  } catch (err) {
    if (err instanceof BackupError) throw err;
    throw new BackupError('RESTORE_DRILL', `restore drill failed: ${(err as Error).message}`);
  } finally {
    if (dir !== undefined) fs.rmSync(dir, { recursive: true, force: true });
  }
}

function main(): void {
  try {
    const cfg = loadBackupConfig();
    runBackup({ sourcePath: cfg.BACKUP_SOURCE_PATH, destDir: cfg.BACKUP_DEST_DIR, keepCount: cfg.BACKUP_KEEP_COUNT });
  } catch (err) {
    if (err instanceof BackupError) {
      process.stderr.write(`${err.step}: ${err.message}\n`);
    } else {
      process.stderr.write(`UNEXPECTED: ${(err as Error).message}\n`);
    }
    process.exit(1);
  }
}

if (require.main === module) main();
