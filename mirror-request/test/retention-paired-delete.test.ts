import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { LocalStore } from '../src/state/localStore';
import { NotificationService } from '../src/notifications/notificationService';

// STO-05 / audit M7. The schema declares no foreign keys, so deleting a
// registration without its queue_job leaves an orphaned job. The notification
// sweeper then reaches getJobRegistration() -> undefined and writes
// lastError = 'registration not found', a terminal 'failed' state. OPS-RUNBOOK
// section 2 tells the operator to delete old rows by hand, which is exactly
// that loose delete.
//
// Production today holds 0 orphaned jobs, so "0 after the script ran" proves
// nothing on its own. Tests 1 and 2 are therefore a COMPARISON on the same
// data: the loose delete creates N orphans, the paired delete creates 0.
//
// Every test runs on a REAL LocalStore on its own temp file; nothing here
// points at the production database (D-06).

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.now();
// A cutoff of "7 days ago"; OLD guests are 30 days old, NEW ones are fresh.
// The value is a fixture, not a recommendation: the retention window is a
// business decision this plan does not make.
const CUTOFF = NOW - 7 * DAY;
const OLD_AT = NOW - 30 * DAY;

type Tables = 'registration' | 'queue_job' | 'processed_id' | 'notification_record' | 'pending_print' | 'event_photo';

describe('STO-05: registration and queue_job are deleted in pairs', () => {
  let dir: string;
  let dbPath: string;
  let store: LocalStore;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'retention-paired-'));
    dbPath = path.join(dir, 'test.sqlite');
    store = new LocalStore(dbPath);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // Ingests one guest through the real path (14-06) and gives it a row in
  // every other table a guest accumulates: notification_record and
  // pending_print always, event_photo when asked. `receivedAt` is spaced by
  // the caller so batch order is deterministic.
  function guest(id: string, receivedAt: number, opts: { photo?: boolean } = {}): void {
    store.ingestRegistration({
      id,
      name: `Guest ${id}`,
      email: `${id}@example.invalid`,
      phone: '',
      mode: 'print',
      registered_at: '2026-09-01 10:00:00.000000',
      received_at: receivedAt,
      queued_at: receivedAt,
    });
    store.enqueueNotification({ jobId: id, photoUrl: `https://cdn.example.invalid/${id}.jpg`, dueAt: NOW - 1000 });
    store.openOrOverwritePendingPrint({
      attemptNo: 1, jobId: id,
      compositePath: `/nonexistent/${id}.png`,
      openedAt: receivedAt,
      expiresAt: receivedAt + 1000,
    });
    if (opts.photo) {
      store.recordEventPhoto({
        jobId: id,
        eventId: 'evt-1',
        guestName: `Guest ${id}`,
        photoUrl: `https://cdn.example.invalid/${id}`,
        capturedAt: receivedAt,
      });
    }
  }

  function oldGuests(n: number, opts: { photoFor?: string } = {}): string[] {
    const ids: string[] = [];
    for (let i = 0; i < n; i += 1) {
      const id = `old-${i}`;
      guest(id, OLD_AT + i * 1000, { photo: id === opts.photoFor });
      ids.push(id);
    }
    return ids;
  }

  function count(table: Tables, ids: string[]): number {
    const col: Record<Tables, string> = {
      registration: 'id',
      queue_job: 'id',
      processed_id: 'reg_id',
      notification_record: 'jobId',
      pending_print: 'jobId',
      event_photo: 'jobId',
    };
    const raw = new Database(dbPath, { readonly: true });
    try {
      const ph = ids.map(() => '?').join(',');
      return (raw.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${col[table]} IN (${ph})`).get(...ids) as { n: number }).n;
    } finally {
      raw.close();
    }
  }

  function registrationNotFoundCount(): number {
    const raw = new Database(dbPath, { readonly: true });
    try {
      return (
        raw.prepare("SELECT COUNT(*) AS n FROM notification_record WHERE lastError = 'registration not found'").get() as {
          n: number;
        }
      ).n;
    } finally {
      raw.close();
    }
  }

  // The operation OPS-RUNBOOK section 2 describes today: delete old
  // registration rows by hand and nothing else.
  function looseDelete(ids: string[]): void {
    const raw = new Database(dbPath);
    try {
      raw.prepare(`DELETE FROM registration WHERE id IN (${ids.map(() => '?').join(',')})`).run(...ids);
    } finally {
      raw.close();
    }
  }

  async function sweep(): Promise<void> {
    // The webhook is never reached by an orphan: attemptDelivery() fails on
    // the missing registration before any fetch. Port 1 makes that explicit.
    const service = new NotificationService(2, store, 'http://127.0.0.1:1', { fetchTimeoutMs: 200 });
    await service.sweep();
  }

  it('1. the loose delete the runbook describes leaves one orphaned job per guest (the BAD half of the comparison)', () => {
    const ids = oldGuests(5);
    expect(store.countRetentionCandidates(CUTOFF).orphanJobs).toBe(0);

    looseDelete(ids);

    expect(store.countRetentionCandidates(CUTOFF).orphanJobs).toBe(5);
  });

  it('2. the paired delete on the same data leaves 0 orphans and nothing of those guests in five tables (the GOOD half)', () => {
    const ids = oldGuests(5);

    const result = store.deleteRegistrationsOlderThan(CUTOFF, 500);

    expect(store.countRetentionCandidates(CUTOFF).orphanJobs).toBe(0);
    for (const table of ['registration', 'queue_job', 'processed_id', 'notification_record', 'pending_print'] as const) {
      expect(count(table, ids), table).toBe(0);
    }
    // Per-table counts are reported, not one total.
    expect(result.deleted).toEqual({
      pending_print: 5,
      notification_record: 5,
      queue_job: 5,
      processed_id: 5,
      registration: 5,
    });
  });

  it('3. event_photo SURVIVES, guest_name still readable (it is denormalized, so it is not an orphan)', () => {
    const ids = oldGuests(5, { photoFor: 'old-2' });
    expect(count('event_photo', ['old-2'])).toBe(1);

    store.deleteRegistrationsOlderThan(CUTOFF, 500);

    expect(count('registration', ids)).toBe(0);
    expect(count('event_photo', ['old-2'])).toBe(1);
    const raw = new Database(dbPath, { readonly: true });
    try {
      const row = raw.prepare('SELECT guest_name FROM event_photo WHERE jobId = ?').get('old-2') as { guest_name: string };
      expect(row.guest_name).toBe('Guest old-2');
    } finally {
      raw.close();
    }
  });

  it('4. a real notification sweep: orphans become "registration not found" after a loose delete, none after a paired delete', async () => {
    // Control first, on its own data: the loose delete DOES produce the M7
    // symptom, so "0" below is not an empty observation.
    const ids = oldGuests(5);
    looseDelete(ids);
    await sweep();
    expect(registrationNotFoundCount()).toBe(5);

    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    store = new LocalStore(dbPath);

    oldGuests(5);
    store.deleteRegistrationsOlderThan(CUTOFF, 500);
    await sweep();
    expect(registrationNotFoundCount()).toBe(0);
  });

  it('5. the cutoff is respected: guests newer than it keep all five tables', () => {
    const oldIds = oldGuests(5);
    const newIds = ['new-0', 'new-1'];
    newIds.forEach((id, i) => guest(id, NOW - 1000 + i, { photo: true }));

    store.deleteRegistrationsOlderThan(CUTOFF, 500);

    expect(count('registration', oldIds)).toBe(0);
    for (const table of ['registration', 'queue_job', 'processed_id', 'notification_record', 'pending_print', 'event_photo'] as const) {
      expect(count(table, newIds), table).toBe(2);
    }
    expect(store.countRetentionCandidates(CUTOFF)).toEqual({ registrations: 0, orphanJobs: 0 });
  });

  it('6. batches run to the end: limit 2 over 5 old guests takes at least 3 batches and deletes all 5', () => {
    const ids = oldGuests(5);

    const result = store.deleteRegistrationsOlderThan(CUTOFF, 2);

    expect(result.batches).toBeGreaterThanOrEqual(3);
    expect(result.deleted.registration).toBe(5);
    expect(count('registration', ids)).toBe(0);
    expect(store.countRetentionCandidates(CUTOFF).orphanJobs).toBe(0);
  });

  it('7. a fault in the second batch rolls THAT batch back whole; the first stays cleanly committed', () => {
    const ids = oldGuests(5);
    const [first, second, third] = [ids.slice(0, 2), ids.slice(2, 4), ids.slice(4)];

    // Throw on the second `DELETE FROM registration`, i.e. in batch 2 AFTER
    // its four child-table deletes already ran inside the transaction.
    const db = (store as unknown as { db: Database.Database }).db;
    const realPrepare = db.prepare.bind(db) as (sql: string) => Database.Statement;
    let registrationDeletes = 0;
    vi.spyOn(db, 'prepare').mockImplementation(((sql: string) => {
      if (/^\s*DELETE FROM registration\b/i.test(sql)) {
        registrationDeletes += 1;
        if (registrationDeletes === 2) throw new Error('injected in batch 2');
      }
      return realPrepare(sql);
    }) as typeof db.prepare);

    expect(() => store.deleteRegistrationsOlderThan(CUTOFF, 2)).toThrow('injected in batch 2');
    vi.restoreAllMocks();

    // Batch 1: gone from all five tables, no orphan.
    for (const table of ['registration', 'queue_job', 'processed_id', 'notification_record', 'pending_print'] as const) {
      expect(count(table, first), `batch 1 ${table}`).toBe(0);
    }
    // Batch 2 and the untouched rest: every table intact, not just registration.
    for (const group of [second, third]) {
      for (const table of ['registration', 'queue_job', 'processed_id', 'notification_record', 'pending_print'] as const) {
        expect(count(table, group), `unprocessed ${table}`).toBe(group.length);
      }
    }
    expect(store.countRetentionCandidates(CUTOFF).orphanJobs).toBe(0);
  });
});
