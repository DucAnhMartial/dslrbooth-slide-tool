import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore, MIGRATIONS } from '../src/state/localStore';
import { installLoopbackOnlyFetch, type LoopbackOnlyFetch } from './helpers/loopbackOnlyFetch';

// ---------------------------------------------------------------------------
// OBS-01 / OBS-02 (Phase 17), store half: four reconciliation reads that put
// the three tables' accounts of the same guest side by side (audit H9: nothing
// in the system compared queue_job.status = 'completed' with notification_record
// or event_photo). Real LocalStore (temp file); the production database is
// never opened.
//
// Every window is a REQUIRED [fromMs, toMs]. Both bounds matter, for opposite
// reasons — see tests 2 and 3. Whether /health reports any of this is plan
// 17-04's business; this file pins what the store counts.
//
// No network is used here. installLoopbackOnlyFetch() is still installed in
// beforeAll (a phase-wide rule: a later edit that makes one of these tests call
// out must be refused, not silently allowed) and the last test requires that it
// refused nothing.
// ---------------------------------------------------------------------------

let gate: LoopbackOnlyFetch;

beforeAll(() => {
  gate = installLoopbackOnlyFetch();
});

afterAll(() => {
  gate.restore();
});

const cleanups: Array<() => void | Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!();
});

type RawDb = {
  prepare(sql: string): { run(...a: unknown[]): unknown; get(...a: unknown[]): unknown; all(...a: unknown[]): unknown[] };
};

function rawDb(store: LocalStore): RawDb {
  return (store as unknown as { db: RawDb }).db;
}

function makeStore(): { store: LocalStore; dbPath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-p17-recon-'));
  const dbPath = path.join(dir, 'test.sqlite');
  const store = new LocalStore(dbPath);
  cleanups.push(() => {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { store, dbPath };
}

const DAY = 86_400_000;

/**
 * A real registration + queue_job through the real store, then moved to the
 * state under test. The `queue_job.status` / `completed_at` write is raw SQL
 * on purpose: `completed` with a NULL `completed_at` (test 6) is a state no
 * writer produces, and that is exactly why it needs a test.
 */
function seedJob(
  store: LocalStore,
  jobId: string,
  opts: { status: string; completedAt: number | null; notification?: boolean; eventPhoto?: boolean },
): void {
  store.ingestRegistration({
    id: jobId,
    name: `Guest ${jobId}`,
    email: `${jobId}@example.invalid`,
    phone: '',
    mode: 'print',
    registered_at: '2026-09-01 10:00:00.000000',
    received_at: 1_000,
    queued_at: 1_000,
  });
  rawDb(store)
    .prepare('UPDATE queue_job SET status = ?, completed_at = ? WHERE id = ?')
    .run(opts.status, opts.completedAt, jobId);
  if (opts.notification) {
    store.enqueueNotification({ jobId, photoUrl: `https://cdn.example.invalid/${jobId}.jpg`, dueAt: 1_000 });
  }
  if (opts.eventPhoto) {
    store.recordEventPhoto({
      jobId,
      eventId: 'evt-test',
      guestName: `Guest ${jobId}`,
      photoUrl: `https://cdn.example.invalid/${jobId}.jpg`,
      capturedAt: opts.completedAt ?? 1_000,
    });
  }
}

/** A pending_print slot driven to 'resolved' by the real writers. */
function seedResolvedPrint(store: LocalStore, jobId: string, resolvedAt: number, withPhotoUrl: boolean): void {
  store.openOrOverwritePendingPrint({ attemptNo: 1, jobId, compositePath: `C:\\x\\${jobId}.png`, openedAt: resolvedAt - 10, expiresAt: resolvedAt + 1_000 });
  expect(store.markPendingPrintFinalized(jobId, 'operator', resolvedAt).matched).toBe(true);
  if (withPhotoUrl) {
    expect(store.setPendingPrintPhotoUrl(jobId, `https://cdn.example.invalid/${jobId}.jpg`)).toBe(true);
  }
}

describe('OBS-01/OBS-02 store half — four windowed reconciliation reads', () => {
  it('test 1: a completed job with no notification_record is counted inside the window and not outside it', () => {
    const { store } = makeStore();
    const T = 1_700_000_000_000;
    seedJob(store, 'job-c1', { status: 'completed', completedAt: T });

    expect(store.countCompletedWithoutNotification(T - 1_000, T + 1_000)).toBe(1);
    expect(store.countCompletedWithoutNotification(T + 5_000, T + 9_000)).toBe(0);
    // Both bounds are inclusive, so a job completed exactly on an edge counts.
    expect(store.countCompletedWithoutNotification(T, T)).toBe(1);
    // A job that HAS a notification_record is not counted, whatever its status.
    seedJob(store, 'job-c1-notified', { status: 'completed', completedAt: T, notification: true });
    expect(store.countCompletedWithoutNotification(T - 1_000, T + 1_000)).toBe(1);
  });

  it('test 2 (upper bound — no false alarm): a job completed a moment ago is outside [now - lookback, now - grace]', () => {
    const { store } = makeStore();
    const now = Date.now();
    seedJob(store, 'job-c2', { status: 'completed', completedAt: now });

    const grace = 300_000;
    const lookback = DAY;
    expect(store.countCompletedWithoutNotification(now - lookback, now - grace)).toBe(0);
    expect(store.countCompletedWithoutEventPhoto(now - lookback, now - grace)).toBe(0);
    // ...and it WOULD be counted with no upper bound — the window is what
    // spares the guest who is still at the booth.
    expect(store.countCompletedWithoutNotification(now - lookback, now + 1_000)).toBe(1);
  });

  it('test 3 (lower bound, D-06): a job completed 90 days ago is outside a 24 h lookback', () => {
    const { store } = makeStore();
    const now = Date.now();
    seedJob(store, 'job-c3', { status: 'completed', completedAt: now - 90 * DAY });

    expect(store.countCompletedWithoutNotification(now - DAY, now - 300_000)).toBe(0);
    expect(store.countCompletedWithoutEventPhoto(now - DAY, now - 300_000)).toBe(0);
    // Without the lower bound the history would pin the answer above zero for
    // ever, and a health page that is always red teaches people to ignore it.
    expect(store.countCompletedWithoutNotification(0, now)).toBe(1);
    expect(store.countCompletedWithoutEventPhoto(0, now)).toBe(1);
  });

  it('test 4: event_photo count is right; a photo-bearing job is not counted; only status completed ever counts', () => {
    const { store } = makeStore();
    const T = 1_700_000_000_000;
    seedJob(store, 'job-c4-bare', { status: 'completed', completedAt: T });
    seedJob(store, 'job-c4-photo', { status: 'completed', completedAt: T, eventPhoto: true });
    seedJob(store, 'job-c4-failed', { status: 'failed', completedAt: T });
    seedJob(store, 'job-c4-nophoto', { status: 'no_photo', completedAt: T });
    seedJob(store, 'job-c4-queued', { status: 'queued', completedAt: T });
    const w: [number, number] = [T - 1_000, T + 1_000];

    expect(store.countCompletedWithoutEventPhoto(...w)).toBe(1);
    // Five jobs, none with a notification_record; only the two whose status is
    // 'completed' may count — never failed, no_photo or queued.
    expect(store.countCompletedWithoutNotification(...w)).toBe(2);
  });

  it('test 5: a resolved pending_print with no photo_url is counted in its resolved_at window; resolved-with-url and awaiting are not', () => {
    const { store } = makeStore();
    const T = 1_700_000_000_000;
    seedResolvedPrint(store, 'job-p5-bare', T, false);
    seedResolvedPrint(store, 'job-p5-url', T, true);
    expect(store.openOrOverwritePendingPrint({ attemptNo: 1, jobId: 'job-p5-awaiting', compositePath: 'C:\\x\\a.png', openedAt: T, expiresAt: T + 60_000 })).toBe('opened');

    expect(store.countResolvedPendingPrintsWithoutPhotoUrl(T - 1_000, T + 1_000)).toBe(1);
    expect(store.countResolvedPendingPrintsWithoutPhotoUrl(T + 5_000, T + 9_000)).toBe(0);
    expect(store.countResolvedPendingPrintsWithoutPhotoUrl(T - 9_000, T - 5_000)).toBe(0);
  });

  it('test 6 (fail-closed): a completed job with completed_at NULL is invisible to the three windowed reads and counted by the fourth', () => {
    const { store } = makeStore();
    seedJob(store, 'job-c6', { status: 'completed', completedAt: null });
    const now = Date.now();

    expect(store.countCompletedWithoutNotification(0, now)).toBe(0);
    expect(store.countCompletedWithoutEventPhoto(0, now)).toBe(0);
    expect(store.countCompletedWithUnknownCompletionTime()).toBe(1);

    // A completed job WITH a time, and a non-completed job without one, are not
    // this read's business.
    seedJob(store, 'job-c6-timed', { status: 'completed', completedAt: now });
    seedJob(store, 'job-c6-queued', { status: 'queued', completedAt: null });
    expect(store.countCompletedWithUnknownCompletionTime()).toBe(1);
  });

  it('test 7: an empty window (fromMs > toMs) is 0 for all three windowed reads — the store only pins the count; 17-04 reads it as a misconfiguration', () => {
    const { store } = makeStore();
    const T = 1_700_000_000_000;
    seedJob(store, 'job-c7', { status: 'completed', completedAt: T });
    seedResolvedPrint(store, 'job-p7', T, false);

    expect(store.countCompletedWithoutNotification(T + 1_000, T - 1_000)).toBe(0);
    expect(store.countCompletedWithoutEventPhoto(T + 1_000, T - 1_000)).toBe(0);
    expect(store.countResolvedPendingPrintsWithoutPhotoUrl(T + 1_000, T - 1_000)).toBe(0);
  });

  it('test 8: idx_queue_job_status_completed_at exists, is used by the window query, and added no column and no migration', () => {
    const { store, dbPath } = makeStore();
    const db = rawDb(store);
    const idx = db
      .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND name = 'idx_queue_job_status_completed_at'")
      .get() as { name: string; sql: string } | undefined;
    expect(idx?.name).toBe('idx_queue_job_status_completed_at');
    expect(idx?.sql.replace(/\s+/g, ' ')).toContain('queue_job (status, completed_at)');

    // The leading equality column + trailing range column is the shape the
    // planner can serve with one index: it must pick it for the window.
    const plan = db
      .prepare(
        "EXPLAIN QUERY PLAN SELECT COUNT(*) FROM queue_job j WHERE j.status = 'completed' AND j.completed_at >= ? AND j.completed_at <= ?",
      )
      .all(0, 1)
      .map((r) => String((r as { detail: string }).detail))
      .join(' | ');
    expect(plan).toContain('idx_queue_job_status_completed_at');

    // Idempotent: a second boot over the same file neither throws nor adds a
    // second index or a schema_version row.
    store.close();
    const reopened = new LocalStore(dbPath);
    cleanups.push(() => reopened.close());
    const rdb = rawDb(reopened);
    expect(
      (rdb.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'idx_queue_job_status_completed_at'").get() as { n: number }).n,
    ).toBe(1);
    // D-04: this phase adds no column, so the migration list is exactly MIGRATIONS (no extra row).
    expect((rdb.prepare('SELECT MAX(version) AS v, COUNT(*) AS n FROM schema_version').get() as { v: number; n: number })).toEqual({
      v: MIGRATIONS.length,
      n: MIGRATIONS.length,
    });
    // ...and pending_print got no second index.
    const ppIdx = rdb.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'pending_print' AND name LIKE 'idx_%'").all();
    expect(ppIdx.map((r) => (r as { name: string }).name)).toEqual(['idx_pending_print_status_expires']);
  });

  it('test 9: the egress gate refused nothing in this file', () => {
    expect(gate.blockedCount).toBe(0);
    expect(gate.blockedHosts).toEqual([]);
  });
});
