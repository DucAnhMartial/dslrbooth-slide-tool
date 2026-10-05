import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { LocalStore } from '../src/state/localStore';
import { RetentionError, readOptions, runRetention, type RetentionOptions } from '../scripts/retention';

// STO-05, the script around the paired delete. Every database here is a
// throwaway in a temp directory (D-06); none is the production file.

const DAY = 24 * 60 * 60 * 1000;
const quiet = (): void => undefined;

describe('scripts/retention.ts: refusals, dry run, apply', () => {
  let work: string;
  let dbPath: string;
  let backupDir: string;

  function seed(n: number, ageDays: number): void {
    const store = new LocalStore(dbPath);
    try {
      for (let i = 0; i < n; i += 1) {
        const t = Date.now() - ageDays * DAY + i;
        store.ingestRegistration({
          id: `r-${ageDays}-${i}`,
          name: 'Retention Guest',
          email: 'g@example.invalid',
          phone: '',
          mode: 'print',
          registered_at: '2026-09-01 10:00:00.000000',
          received_at: t,
          queued_at: t,
        });
      }
    } finally {
      store.close();
    }
  }

  function rows(table: string): number {
    const db = new Database(dbPath, { readonly: true });
    try {
      return (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
    } finally {
      db.close();
    }
  }

  function opts(over: Partial<RetentionOptions> = {}): RetentionOptions {
    return {
      dbPath,
      productionPath: path.join(work, 'not-this-one.sqlite'),
      days: 7,
      batchLimit: 500,
      apply: false,
      confirmProduction: false,
      backupDir,
      backupMaxAgeHours: 24,
      ...over,
    };
  }

  function freshBackup(): void {
    fs.writeFileSync(path.join(backupDir, 'extension-service.2026-10-05T00-00-00-000Z.sqlite'), 'x');
  }

  beforeEach(() => {
    work = fs.mkdtempSync(path.join(os.tmpdir(), 'retention-script-'));
    dbPath = path.join(work, 'db.sqlite');
    backupDir = path.join(work, 'backups');
    fs.mkdirSync(backupDir);
    seed(3, 30);
    seed(2, 1);
  });

  afterEach(() => {
    fs.rmSync(work, { recursive: true, force: true });
  });

  it('a missing RETENTION_DAYS refuses with RETENTION_DAYS_MISSING and never guesses a window', () => {
    expect(() => readOptions({}, dbPath, () => backupDir)).toThrow(RetentionError);
    try {
      readOptions({ RETENTION_DAYS: '  ' }, dbPath, () => backupDir);
      expect.unreachable();
    } catch (e) {
      expect((e as RetentionError).step).toBe('RETENTION_DAYS_MISSING');
    }
  });

  it('rejects 0, fractions and junk for RETENTION_DAYS; only the exact word yes-delete turns apply on', () => {
    for (const bad of ['0', '1.5', '-3', 'abc', '99999']) {
      expect(() => readOptions({ RETENTION_DAYS: bad }, dbPath, () => backupDir), bad).toThrow(RetentionError);
    }
    for (const notApply of [undefined, 'true', '1', 'yes', 'YES-DELETE']) {
      expect(readOptions({ RETENTION_DAYS: '7', RETENTION_APPLY: notApply }, dbPath, () => backupDir).apply, String(notApply)).toBe(false);
    }
    expect(readOptions({ RETENTION_DAYS: '7', RETENTION_APPLY: 'yes-delete' }, dbPath, () => backupDir).apply).toBe(true);
  });

  it('the dry run counts, prints the cutoff, and leaves the file byte for byte as it was', () => {
    const before = fs.readFileSync(dbPath);
    const lines: string[] = [];
    const result = runRetention(opts(), (l) => lines.push(l));

    expect(result.mode).toBe('dry-run');
    expect(result.before).toEqual({ registrations: 3, orphanJobs: 0 });
    expect(lines.some((l) => l.startsWith('RETENTION_CUTOFF days=7 epoch_ms='))).toBe(true);
    expect(lines.some((l) => l.startsWith('RETENTION_DRY_RUN'))).toBe(true);
    expect(fs.readFileSync(dbPath).equals(before)).toBe(true);
    expect(rows('registration')).toBe(5);
  });

  it('apply on the production path needs RETENTION_CONFIRM_PRODUCTION and deletes nothing when refused', () => {
    freshBackup();
    expect(() => runRetention(opts({ apply: true, productionPath: dbPath }), quiet, (p) => new LocalStore(p))).toThrow(/REFUSING_PRODUCTION|production database/);
    try {
      runRetention(opts({ apply: true, productionPath: dbPath }), quiet, (p) => new LocalStore(p));
    } catch (e) {
      expect((e as RetentionError).step).toBe('REFUSING_PRODUCTION');
    }
    expect(rows('registration')).toBe(5);
  });

  it('apply without a recent backup refuses with NO_RECENT_BACKUP and deletes nothing', () => {
    try {
      runRetention(opts({ apply: true }), quiet, (p) => new LocalStore(p));
      expect.unreachable();
    } catch (e) {
      expect((e as RetentionError).step).toBe('NO_RECENT_BACKUP');
    }
    expect(rows('registration')).toBe(5);
  });

  it('apply with a recent backup deletes the 3 old guests as pairs and keeps the 2 new ones', () => {
    freshBackup();
    const lines: string[] = [];
    const result = runRetention(opts({ apply: true, batchLimit: 2 }), (l) => lines.push(l), (p) => new LocalStore(p));

    expect(result.after).toEqual({ registrations: 0, orphanJobs: 0 });
    expect(rows('registration')).toBe(2);
    expect(rows('queue_job')).toBe(2);
    expect(rows('processed_id')).toBe(2);
    expect(lines.find((l) => l.startsWith('RETENTION_DELETED'))).toBe(
      'RETENTION_DELETED batches=2 pending_print=0 notification_record=0 queue_job=3 processed_id=3 registration=3',
    );
    expect(lines.some((l) => l.startsWith('RETENTION_AFTER registrations=0 orphan_jobs=0'))).toBe(true);
  });
});
