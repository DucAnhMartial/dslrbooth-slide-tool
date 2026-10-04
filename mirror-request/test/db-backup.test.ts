import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import { LocalStore } from '../src/state/localStore';
import { BACKUP_TABLES, BackupError, runBackup, type BackupResult } from '../scripts/backupDatabase';

// OPS-04. Every source here is a throwaway database built in a temp directory
// (D-06 — never the production file) and every destination is another temp
// directory (D-01 — never anything under mirror-request/data/). Both are
// removed in afterEach; global-teardown only sweeps data/test-*.sqlite and
// would not find them.

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const quiet = (): void => undefined;

describe('OPS-04 db backup: rotation, restore drill and the lost-WAL control', () => {
  let work: string;
  let sourcePath: string;
  let destDir: string;
  let store: LocalStore;
  const extraDirs: string[] = [];

  function seed(n: number, from = 0): void {
    for (let i = from; i < from + n; i += 1) {
      const id = `T${String(i).padStart(7, '0')}`;
      store.upsertRegistration({
        id,
        name: `Guest ${i}`,
        email: `guest${i}@example.invalid`,
        phone: `000${i}`,
        mode: 'photo',
        registered_at: '2026-10-04 10:00:00.000000',
      });
      store.enqueueJob({ id, queued_at: 1_000 + i });
    }
  }

  function counts(dbFile: string): Record<string, number> {
    const db = new Database(dbFile, { readonly: true, fileMustExist: true });
    try {
      const out: Record<string, number> = {};
      for (const t of BACKUP_TABLES) {
        out[t] = (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
      }
      return out;
    } finally {
      db.close();
    }
  }

  function backup(keepCount: number): BackupResult {
    return runBackup({ sourcePath, destDir, keepCount }, quiet);
  }

  const sqliteFiles = (): string[] =>
    fs.readdirSync(destDir).filter((n) => /^extension-service\..*\.sqlite$/.test(n)).sort();
  const manifestFiles = (): string[] => fs.readdirSync(destDir).filter((n) => n.endsWith('.manifest.json')).sort();

  beforeEach(() => {
    work = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-dbbackup-'));
    sourcePath = path.join(work, 'source.sqlite');
    destDir = path.join(work, 'dest');
    // Left OPEN for the whole test: the rows stay in the WAL, exactly the
    // state the production database is in.
    store = new LocalStore(sourcePath);
    seed(5);
  });

  afterEach(() => {
    store.close();
    fs.rmSync(work, { recursive: true, force: true });
    for (const d of extraDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  // Test 1
  it('rotation keeps exactly the N newest backups after N + 2 runs', () => {
    const keep = 3;
    const made: string[] = [];
    for (let i = 0; i < keep + 2; i += 1) made.push(backup(keep).name);

    const left = sqliteFiles();
    expect(left).toHaveLength(keep);
    expect(left).toEqual([...made].sort().slice(-keep));
  });

  // Test 2
  it('rotation deletes the manifest of every backup it removes: no orphan in either direction', () => {
    for (let i = 0; i < 5; i += 1) backup(2);

    const sq = sqliteFiles();
    const mf = manifestFiles();
    expect(sq).toHaveLength(2);
    expect(mf).toHaveLength(2);
    expect(mf).toEqual(sq.map((s) => s.replace(/\.sqlite$/, '.manifest.json')));
  });

  // Test 3
  it('restore drill: the newest backup copied to a SECOND temp directory reopens with row counts equal to its own manifest', () => {
    const result = backup(3);
    const manifest = JSON.parse(fs.readFileSync(result.backupPath.replace(/\.sqlite$/, '.manifest.json'), 'utf8'));

    const restoreDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-dbbackup-restore-'));
    extraDirs.push(restoreDir);
    const restored = path.join(restoreDir, 'restored.sqlite');
    fs.copyFileSync(result.backupPath, restored);

    expect(counts(restored)).toEqual(manifest.rows);
    // The rows that were still only in the source's WAL made it into the backup.
    expect(manifest.rows.registration).toBe(5);
    expect(manifest.rows.queue_job).toBe(5);
  });

  // Test 4 — the control for Test 3.
  it('control: a row added to the source AFTER the backup is absent from the restored copy, which still matches its manifest', () => {
    const result = backup(3);
    const manifest = JSON.parse(fs.readFileSync(result.backupPath.replace(/\.sqlite$/, '.manifest.json'), 'utf8'));

    seed(1, 100); // the source moves on

    const restoreDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-dbbackup-restore-'));
    extraDirs.push(restoreDir);
    const restored = path.join(restoreDir, 'restored.sqlite');
    fs.copyFileSync(result.backupPath, restored);

    const nowInSource = store.getQueuedJobs().length;
    expect(nowInSource).toBe(6);
    expect(counts(restored).registration).toBe(5); // differs from the source...
    expect(counts(restored)).toEqual(manifest.rows); // ...and still equals its manifest
  });

  // Test 5 — locks the premise that justifies the row-count comparison.
  it('a copy that loses the WAL still passes integrity_check but reads FEWER rows: integrity_check alone cannot close OPS-04', () => {
    const walDir = path.join(work, 'wal');
    fs.mkdirSync(walDir);
    const live = path.join(walDir, 'live.sqlite');
    const db = new Database(live);
    try {
      db.pragma('journal_mode = WAL');
      db.exec('CREATE TABLE t (n INTEGER)');
      for (let i = 0; i < 5; i += 1) db.prepare('INSERT INTO t VALUES (?)').run(i);
      db.pragma('wal_checkpoint(TRUNCATE)'); // the first five reach the main file
      for (let i = 5; i < 10; i += 1) db.prepare('INSERT INTO t VALUES (?)').run(i); // these stay in the WAL

      expect((db.prepare('SELECT COUNT(*) AS n FROM t').get() as { n: number }).n).toBe(10);

      const lossy = path.join(walDir, 'lossy.sqlite');
      fs.copyFileSync(live, lossy); // the main file only, as `cp` of the .sqlite would
      const copy = new Database(lossy, { readonly: true });
      try {
        expect(copy.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }]);
        const n = (copy.prepare('SELECT COUNT(*) AS n FROM t').get() as { n: number }).n;
        expect(n).toBeLessThan(10);
      } finally {
        copy.close();
      }
    } finally {
      db.close();
    }
  });

  // Test 6
  it('a .partial file is never counted by rotation and never deleted by it', () => {
    fs.mkdirSync(destDir, { recursive: true, mode: 0o700 });
    const stray = path.join(destDir, 'extension-service.2000-01-01T00-00-00-000Z.sqlite.partial');
    fs.writeFileSync(stray, 'half-written', { mode: 0o600 });

    for (let i = 0; i < 4; i += 1) backup(2);

    expect(fs.readFileSync(stray, 'utf8')).toBe('half-written');
    expect(sqliteFiles()).toHaveLength(2);
  });

  // Not in the plan's six, but each one pins a hard constraint of the plan.
  it('writes the backup 600 inside a 700 directory, as one file with no -wal/-shm sidecar', () => {
    const result = backup(3);

    expect(fs.statSync(destDir).mode & 0o777).toBe(0o700);
    expect(fs.statSync(result.backupPath).mode & 0o777).toBe(0o600);
    expect(fs.statSync(result.backupPath.replace(/\.sqlite$/, '.manifest.json')).mode & 0o777).toBe(0o600);
    expect(fs.readdirSync(destDir).filter((n) => /-(wal|shm)$/.test(n))).toEqual([]);
  });

  it('never modifies the source: the main file and the WAL are byte-identical after a backup', () => {
    const digest = (p: string): string => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
    const before = [digest(sourcePath), digest(`${sourcePath}-wal`)];

    backup(3);

    expect([digest(sourcePath), digest(`${sourcePath}-wal`)]).toEqual(before);
  });

  it('refuses a destination inside the repository and creates nothing there', () => {
    const inside = path.join(REPO_ROOT, 'gsd-test-should-never-exist');

    let thrown: unknown;
    try {
      runBackup({ sourcePath, destDir: inside, keepCount: 3 }, quiet);
    } catch (err) {
      thrown = err;
    }

    expect(thrown).toBeInstanceOf(BackupError);
    expect((thrown as BackupError).step).toBe('DEST_INSIDE_REPO');
    expect(fs.existsSync(inside)).toBe(false);
  });
});
