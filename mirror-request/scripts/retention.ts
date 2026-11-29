/**
 * STO-05 — delete old registrations TOGETHER with their queue_job (audit M7).
 *
 *   RETENTION_DAYS=<n> npm run db:retention                       # dry run
 *   RETENTION_DAYS=<n> RETENTION_APPLY=yes-delete npm run db:retention
 *
 * Configuration is environment variables, not argv (same reason as
 * backupDatabase.ts: a cron line stays readable and one stray space cannot
 * shift an argument):
 *
 *   RETENTION_DAYS            REQUIRED, no default. Rows with received_at older
 *                             than this many days are the candidates.
 *   RETENTION_DB_PATH         the database to open; defaults to LOCAL_STORE_PATH.
 *   RETENTION_BATCH_LIMIT     registrations per transaction; default 500.
 *   RETENTION_APPLY           only the exact value `yes-delete` deletes. Anything
 *                             else, `true` and `1` included, stays a dry run.
 *   RETENTION_CONFIRM_PRODUCTION  `yes`, required on top of the above when the
 *                             target is the production database itself.
 *   RETENTION_BACKUP_MAX_AGE_HOURS  default 24; how fresh the newest backup in
 *                             BACKUP_DEST_DIR must be before a real delete runs.
 *
 * Why RETENTION_DAYS has no default: the retention window is a business
 * decision nobody has made. `registration` holds guests' names, emails and
 * phones, and `queue_job` is the only thing that answers "I never got my
 * photo" (audit C3). A guessed default would delete guest data on a schedule
 * nobody agreed to, so a missing value stops the script. The choice is tracked
 * as B-2 in .planning/UAT-PENDING-v1.1.md. This plan installs no cron entry.
 *
 * Why this is a script and not a foreign key: SQLite cannot add a FOREIGN KEY
 * with ALTER TABLE, only by recreating the table, which Phase 14 D-09 forbids.
 *
 * Why this goes through LocalStore for the delete, unlike backupDatabase.ts:
 * deleting a guest is business SQL (which tables make up "one guest" is defined
 * in LocalStore.ingestRegistration() and deleteRegistrationsOlderThan()), while
 * VACUUM INTO is an operational command on a connection LocalStore by design
 * cannot open. The dry run, however, must touch nothing: it opens a
 * { readonly: true } handle, because `new LocalStore()` opens read-write and
 * runs bootstrap()/migrate(), which on production is a real mutation.
 *
 * What it never logs: only COUNT(*) aggregates, the same rule
 * src/ops/healthRoute.ts and backupDatabase.ts impose on themselves. No name,
 * email or phone from `registration`, and no share URL from `event_photo`.
 *
 * event_photo is never deleted (audit C3: the event's photo history cannot be
 * recovered from anywhere else).
 */
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { loadBackupConfig } from '../src/config';
import { countRetentionCandidates } from '../src/state/retentionQueries';
import type { LocalStore } from '../src/state/localStore';

const DAY_MS = 24 * 60 * 60 * 1000;
const BACKUP_NAME = /^extension-service\..*\.sqlite$/;

/** A refused or failed step. `step` is the first token of the line printed. */
export class RetentionError extends Error {
  constructor(
    public readonly step: string,
    message: string,
  ) {
    super(message);
    this.name = 'RetentionError';
  }
}

export interface RetentionOptions {
  dbPath: string;
  /** The production database path, resolved. Compared with dbPath. */
  productionPath: string;
  days: number;
  batchLimit: number;
  apply: boolean;
  confirmProduction: boolean;
  backupDir: string;
  backupMaxAgeHours: number;
  /** Injected so a caller can pin the clock. */
  now?: number;
}

export interface RetentionResult {
  mode: 'dry-run' | 'apply';
  cutoffMs: number;
  before: { registrations: number; orphanJobs: number };
  after?: { registrations: number; orphanJobs: number };
  batches?: number;
  deleted?: Record<string, number>;
}

/** Parses the environment. Throws RetentionError; never guesses a window. */
export function readOptions(env: NodeJS.ProcessEnv, productionPath: string, backupDir: () => string): RetentionOptions {
  const raw = env.RETENTION_DAYS;
  if (raw === undefined || raw.trim() === '') {
    throw new RetentionError(
      'RETENTION_DAYS_MISSING',
      'RETENTION_DAYS is not set. The retention window is a business decision and this script does not guess it ' +
        '(see B-2 in .planning/UAT-PENDING-v1.1.md). Nothing was opened and nothing was deleted.',
    );
  }
  // An integer of at least 1: 0 would make "older than now" take every guest
  // that is still in the queue, and a fraction is not a window anyone chose.
  if (!/^\d+$/.test(raw.trim()) || Number(raw) < 1 || Number(raw) > 36500) {
    throw new RetentionError('RETENTION_DAYS_INVALID', `RETENTION_DAYS must be an integer from 1 to 36500, got "${raw}"`);
  }

  const rawLimit = env.RETENTION_BATCH_LIMIT;
  let batchLimit = 500;
  if (rawLimit !== undefined && rawLimit.trim() !== '') {
    if (!/^\d+$/.test(rawLimit.trim()) || Number(rawLimit) < 1 || Number(rawLimit) > 10000) {
      throw new RetentionError('RETENTION_BATCH_LIMIT_INVALID', `RETENTION_BATCH_LIMIT must be an integer from 1 to 10000, got "${rawLimit}"`);
    }
    batchLimit = Number(rawLimit);
  }

  const rawAge = env.RETENTION_BACKUP_MAX_AGE_HOURS;
  let backupMaxAgeHours = 24;
  if (rawAge !== undefined && rawAge.trim() !== '') {
    if (!/^\d+$/.test(rawAge.trim()) || Number(rawAge) < 1) {
      throw new RetentionError('RETENTION_BACKUP_MAX_AGE_HOURS_INVALID', `RETENTION_BACKUP_MAX_AGE_HOURS must be an integer of at least 1, got "${rawAge}"`);
    }
    backupMaxAgeHours = Number(rawAge);
  }

  return {
    dbPath: path.resolve(env.RETENTION_DB_PATH || productionPath),
    productionPath,
    days: Number(raw),
    batchLimit,
    // Exactly `yes-delete`. A boolean flag is too easy to switch on by hand.
    apply: env.RETENTION_APPLY === 'yes-delete',
    confirmProduction: env.RETENTION_CONFIRM_PRODUCTION === 'yes',
    backupDir: backupDir(),
    backupMaxAgeHours,
  };
}

/** Same file, by path or by inode (symlinks and hard links resolve equal). */
function isSameFile(a: string, b: string): boolean {
  if (path.resolve(a) === path.resolve(b)) return true;
  try {
    const sa = fs.statSync(a);
    const sb = fs.statSync(b);
    return sa.dev === sb.dev && sa.ino === sb.ino;
  } catch {
    return false;
  }
}

function hasRecentBackup(dir: string, maxAgeHours: number, now: number): boolean {
  let entries: string[];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return false;
  }
  return entries
    .filter((n) => BACKUP_NAME.test(n))
    .some((n) => now - fs.statSync(path.join(dir, n)).mtimeMs <= maxAgeHours * 60 * 60 * 1000);
}

/**
 * Opens the store for a real delete. LocalStore is loaded HERE and not at the
 * top of the file: it pulls in config.ts (a full service .env) and the logger,
 * which the refusals and the dry run must not depend on. Injectable so a test,
 * which runs under an ES-module loader where a bare require() of a .ts file
 * fails, can pass its own.
 */
export function openLocalStore(dbPath: string): LocalStore {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { LocalStore: Store } = require('../src/state/localStore') as typeof import('../src/state/localStore');
  return new Store(dbPath);
}

export function runRetention(
  opts: RetentionOptions,
  log: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
  openStore: (dbPath: string) => LocalStore = openLocalStore,
): RetentionResult {
  const now = opts.now ?? Date.now();
  const cutoffMs = now - opts.days * DAY_MS;
  const mode = opts.apply ? 'apply' : 'dry-run';

  // Printed BEFORE anything is opened: a date that was never printed is a
  // date nobody can check after the data is gone.
  log(`RETENTION_TARGET db=${opts.dbPath} mode=${mode}`);
  log(`RETENTION_CUTOFF days=${opts.days} epoch_ms=${cutoffMs} iso=${new Date(cutoffMs).toISOString()}`);

  if (!fs.existsSync(opts.dbPath)) {
    throw new RetentionError('DB_NOT_FOUND', `${opts.dbPath} does not exist`);
  }

  if (opts.apply) {
    // The production database holds the 136 queued jobs that are the stop
    // condition of UAT-PENDING-v1.1.md section A until QUE-06 (Phase 16)
    // clears the queue ON PURPOSE. A real delete there needs one more,
    // separate word from the operator.
    if (isSameFile(opts.dbPath, opts.productionPath) && !opts.confirmProduction) {
      throw new RetentionError(
        'REFUSING_PRODUCTION',
        `${opts.dbPath} is the production database (LOCAL_STORE_PATH). A real delete there also needs RETENTION_CONFIRM_PRODUCTION=yes`,
      );
    }
    // This is the one delete in the project that cannot be undone, and
    // OPS-04 made its recovery point exist: use it.
    if (!hasRecentBackup(opts.backupDir, opts.backupMaxAgeHours, now)) {
      throw new RetentionError(
        'NO_RECENT_BACKUP',
        `no extension-service.*.sqlite newer than ${opts.backupMaxAgeHours}h in ${opts.backupDir}; run npm run db:backup first`,
      );
    }
  }

  if (!opts.apply) {
    // Read-only handle: counts only, nothing is created, migrated or checkpointed.
    const ro = new Database(opts.dbPath, { readonly: true, fileMustExist: true });
    try {
      const before = countRetentionCandidates(ro, cutoffMs);
      log(`RETENTION_CANDIDATES registrations=${before.registrations} orphan_jobs=${before.orphanJobs}`);
      log(`RETENTION_DRY_RUN nothing was deleted; set RETENTION_APPLY=yes-delete to delete`);
      return { mode, cutoffMs, before };
    } finally {
      ro.close();
    }
  }

  const store = openStore(opts.dbPath);
  try {
    const before = store.countRetentionCandidates(cutoffMs);
    log(`RETENTION_CANDIDATES registrations=${before.registrations} orphan_jobs=${before.orphanJobs}`);

    const { batches, deleted } = store.deleteRegistrationsOlderThan(cutoffMs, opts.batchLimit);
    log(
      `RETENTION_DELETED batches=${batches} pending_print=${deleted.pending_print} ` +
        `notification_record=${deleted.notification_record} queue_job=${deleted.queue_job} ` +
        `processed_id=${deleted.processed_id} registration=${deleted.registration}`,
    );

    const after = store.countRetentionCandidates(cutoffMs);
    log(`RETENTION_AFTER registrations=${after.registrations} orphan_jobs=${after.orphanJobs}`);
    // The criterion is 0 orphaned jobs. The script checks it itself instead of
    // leaving that to a gate outside it.
    if (after.orphanJobs !== 0) {
      throw new RetentionError('RETENTION_ORPHANS', `${after.orphanJobs} queue_job rows have no registration after the delete`);
    }
    return { mode, cutoffMs, before, after, batches, deleted };
  } finally {
    store.close();
  }
}

function main(): void {
  try {
    const productionPath = path.resolve(process.env.LOCAL_STORE_PATH || './data/extension-service.sqlite');
    // A thunk, so a missing RETENTION_DAYS is reported before any other config is read.
    const opts = readOptions(process.env, productionPath, () => loadBackupConfig().BACKUP_DEST_DIR);
    runRetention(opts);
    process.stdout.write('RETENTION_OK\n');
  } catch (err) {
    if (err instanceof RetentionError) {
      process.stderr.write(`${err.step}: ${err.message}\n`);
    } else {
      process.stderr.write(`UNEXPECTED: ${(err as Error).message}\n`);
    }
    process.exit(1);
  }
}

if (require.main === module) main();
