import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import { NotificationService } from '../src/notifications/notificationService';
import { installLoopbackOnlyFetch, type LoopbackOnlyFetch } from './helpers/loopbackOnlyFetch';

// ---------------------------------------------------------------------------
// CMS-08 (Phase 17), store half: requeueFailedNotification() is the ONLY
// writer allowed to touch a terminal notification row, and it must touch
// `failed` and nothing else. Real LocalStore (temp file) throughout; the
// end-to-end tests use a real http.Server on 127.0.0.1.
//
// D-01 — nothing here may reach a third party. Same three layers as
// notification-retry-window.test.ts: explicit 127.0.0.1 webhook URL as the
// third constructor argument (never getConfig(), whose value in a test is
// production's), photoUrl ending `.jpg` so resolveDisplayableImageUrl()
// returns before forming a request, and installLoopbackOnlyFetch() which throws
// for any other host. The last test requires it to have refused nothing.
// The six real `failed` rows of 2026-08 belong to real guests; none of their
// data appears here, and the production database is never opened.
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

function makeStore(): LocalStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-p17-requeue-'));
  const store = new LocalStore(path.join(dir, 'test.sqlite'));
  cleanups.push(() => {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return store;
}

/** The whole row, every column, as SQLite holds it — not a projection of it. */
function rawRow(store: LocalStore, jobId: string): Record<string, unknown> | undefined {
  const db = (store as unknown as { db: { prepare(sql: string): { get(...a: unknown[]): unknown } } }).db;
  return db.prepare('SELECT * FROM notification_record WHERE jobId = ?').get(jobId) as
    | Record<string, unknown>
    | undefined;
}

function rowCount(store: LocalStore): number {
  return Object.values(store.countNotificationsByStatus()).reduce((a, b) => a + b, 0);
}

/**
 * A real registration + queue_job + notification row through the real store,
 * then driven to `status`/`attempts`/`lastError` the way the sweeper writes
 * them. `withPhotoUrl: false` models the legacy rows migration 2/3 failed
 * ('photoUrl unavailable') — a row with no URL at all.
 */
function seed(
  store: LocalStore,
  jobId: string,
  opts: { status: string; attempts?: number; lastError?: string; withPhotoUrl?: boolean; dueAt?: number },
): void {
  const dueAt = opts.dueAt ?? Date.now() - 60_000;
  store.ingestRegistration({
    id: jobId,
    name: `Guest ${jobId}`,
    email: `${jobId}@example.invalid`,
    phone: '',
    mode: 'print',
    registered_at: '2026-09-01 10:00:00.000000',
    received_at: dueAt,
    queued_at: dueAt,
  });
  if (opts.withPhotoUrl !== false) {
    store.enqueueNotification({ jobId, photoUrl: `https://cdn.example.invalid/${jobId}.jpg`, dueAt });
  }
  store.saveNotification({
    jobId,
    status: opts.status,
    attempts: opts.attempts ?? 0,
    lastError: opts.lastError,
    dueAt,
  });
}

function loopbackUrl(webhookUrl: string): string {
  if (new URL(webhookUrl).hostname !== '127.0.0.1') {
    throw new Error('test refused a non-loopback webhook URL (D-01)');
  }
  return webhookUrl;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

interface Receiver {
  url: string;
  /** Every request that reached the receiver, by jobId, in arrival order. */
  requests: string[];
  forJob(jobId: string): number;
  /** Resolves when the request for `jobId` has arrived. */
  arrived(jobId: string): Promise<void>;
}

/**
 * `hold(jobId)` returns true for a job whose response is parked until
 * `release(jobId)`; every other job is answered 200 at once.
 */
async function startReceiver(
  hold: (jobId: string) => boolean = () => false,
): Promise<Receiver & { release(jobId: string): void }> {
  const requests: string[] = [];
  const parked = new Map<string, ServerResponse>();
  const waiters = new Map<string, Array<() => void>>();
  const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      let jobId = '<unparseable>';
      try {
        jobId = String(JSON.parse(Buffer.concat(chunks).toString('utf8')).jobId);
      } catch {
        /* a body this test did not send; counted under <unparseable> */
      }
      requests.push(jobId);
      for (const w of waiters.get(jobId) ?? []) w();
      if (hold(jobId)) parked.set(jobId, res);
      else res.writeHead(200).end('ok');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanups.push(
    () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  );
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/webhook/json`,
    requests,
    forJob: (id) => requests.filter((r) => r === id).length,
    arrived: (id) =>
      requests.includes(id)
        ? Promise.resolve()
        : new Promise<void>((resolve) => waiters.set(id, [...(waiters.get(id) ?? []), resolve])),
    release: (id) => {
      parked.get(id)?.writeHead(200).end('ok');
      parked.delete(id);
    },
  };
}

describe('CMS-08 store half — requeueFailedNotification()', () => {
  it('test 1: a failed row with a photoUrl goes back to retrying, attempts 0, due now; photoUrl and lastError are kept', () => {
    const store = makeStore();
    seed(store, 'job-r1', { status: 'failed', attempts: 3, lastError: 'fetch failed' });
    const before = store.getNotification('job-r1');
    const t0 = Date.now();

    expect(store.requeueFailedNotification('job-r1')).toBe(true);

    const after = store.getNotification('job-r1');
    expect(after?.status).toBe('retrying');
    expect(after?.attempts).toBe(0);
    expect(after?.dueAt).toBeGreaterThanOrEqual(t0 - 1_000);
    expect(after?.dueAt).toBeLessThanOrEqual(Date.now() + 1_000);
    expect(after?.photoUrl).toBe(before?.photoUrl);
    expect(after?.lastError).toBe('fetch failed');
    // ...and the sweeper can see it, which is the whole point of the door.
    expect(store.getDueNotifications(Date.now() + 1, 10).map((r) => r.jobId)).toContain('job-r1');
  });

  it('test 2: a delivered row is not touched in any column — a delivered guest is never sent a second photo', () => {
    const store = makeStore();
    seed(store, 'job-r2', { status: 'delivered', attempts: 1, lastError: undefined });
    const before = rawRow(store, 'job-r2');
    expect(before?.status).toBe('delivered');

    expect(store.requeueFailedNotification('job-r2')).toBe(false);

    // Every column, updatedAt included: a door that rewrote `attempts` on a
    // delivered row and then said `false` would still have written to a
    // terminal row.
    expect(rawRow(store, 'job-r2')).toEqual(before);
    expect(store.getDueNotifications(Date.now() + 1, 10).map((r) => r.jobId)).not.toContain('job-r2');
  });

  it('test 3: pending, retrying and sending rows are not touched — the door is not a reset button for a row in flight', () => {
    const store = makeStore();
    for (const status of ['pending', 'retrying', 'sending']) {
      seed(store, `job-r3-${status}`, { status, attempts: 2, lastError: 'fetch failed', dueAt: Date.now() + 30_000 });
      const before = rawRow(store, `job-r3-${status}`);
      expect(before?.status).toBe(status);

      expect(store.requeueFailedNotification(`job-r3-${status}`), status).toBe(false);

      expect(rawRow(store, `job-r3-${status}`), status).toEqual(before);
    }
  });

  it('test 4: a failed row with no photoUrl is refused — the sweeper could never pick it, so success would be a lie', () => {
    const store = makeStore();
    seed(store, 'job-r4', {
      status: 'failed',
      attempts: 0,
      lastError: 'photoUrl unavailable — record predates persisted-queue migration',
      withPhotoUrl: false,
    });
    const before = rawRow(store, 'job-r4');
    expect(before?.photoUrl).toBeNull();

    expect(store.requeueFailedNotification('job-r4')).toBe(false);

    expect(rawRow(store, 'job-r4')).toEqual(before);
    expect(store.getDueNotifications(Date.now() + 1, 10)).toHaveLength(0);
  });

  it('test 5: an unknown jobId returns false and creates no row — the door is not an INSERT', () => {
    const store = makeStore();
    seed(store, 'job-r5-other', { status: 'failed', attempts: 3, lastError: 'fetch failed' });
    const rowsBefore = rowCount(store);

    expect(store.requeueFailedNotification('job-does-not-exist')).toBe(false);

    expect(rowCount(store)).toBe(rowsBefore);
    expect(rawRow(store, 'job-does-not-exist')).toBeUndefined();
  });

  it('test 6a: after a requeue the sweeper — the only sender — delivers exactly once', async () => {
    const store = makeStore();
    seed(store, 'job-r6a', { status: 'failed', attempts: 3, lastError: 'fetch failed' });
    const receiver = await startReceiver();

    expect(store.requeueFailedNotification('job-r6a')).toBe(true);
    // The requeue itself sent nothing.
    expect(receiver.requests).toHaveLength(0);

    const service = new NotificationService(6, store, loopbackUrl(receiver.url), { sweepLimit: 5, fetchTimeoutMs: 2_000 });
    await service.sweep();

    expect(store.getNotification('job-r6a')?.status).toBe('delivered');
    expect(store.getNotification('job-r6a')?.attempts).toBe(1);
    expect(receiver.forJob('job-r6a')).toBe(1);

    // A second sweep, and a second requeue attempt on the now-delivered row,
    // add nothing.
    await service.sweep();
    expect(store.requeueFailedNotification('job-r6a')).toBe(false);
    await service.sweep();
    expect(receiver.forJob('job-r6a')).toBe(1);
  });

  it('test 6b: two requeued rows, two INSTANCES sharing one store, sweeps overlapping — one request per row', async () => {
    const store = makeStore();
    seed(store, 'job-r6b-1', { status: 'failed', attempts: 3, lastError: 'fetch failed' });
    seed(store, 'job-r6b-2', { status: 'failed', attempts: 3, lastError: 'fetch failed' });
    // job 1's response is parked, so sweep A is mid-fetch on it while B runs.
    const receiver = await startReceiver((id) => id === 'job-r6b-1');

    expect(store.requeueFailedNotification('job-r6b-1')).toBe(true);
    await sleep(5); // distinct dueAt, so the sweep order is job 1 then job 2
    expect(store.requeueFailedNotification('job-r6b-2')).toBe(true);

    // TWO instances: with one, the `sweeping` flag turns the second sweep into
    // a no-op and this test would pass while proving nothing.
    const serviceA = new NotificationService(6, store, loopbackUrl(receiver.url), { sweepLimit: 5, fetchTimeoutMs: 5_000 });
    const serviceB = new NotificationService(6, store, loopbackUrl(receiver.url), { sweepLimit: 5, fetchTimeoutMs: 5_000 });

    const sweepA = serviceA.sweep(); // snapshot = [job 1, job 2]; claims job 1; parked in its fetch
    await receiver.arrived('job-r6b-1');
    await serviceB.sweep(); // job 1 is 'sending' under lease, so B takes job 2 and delivers it
    expect(store.getNotification('job-r6b-2')?.status).toBe('delivered');

    // The state every delivered row reaches once its lease has run out. Without
    // this the lease deadline B left in dueAt blocks A's claim BY ITSELF and
    // the status predicate is never what says no (measured in 17-01).
    store.saveNotification({ jobId: 'job-r6b-2', status: 'delivered', attempts: 1, dueAt: 1 });

    receiver.release('job-r6b-1');
    await sweepA; // A now reaches job 2 from its stale snapshot and must be refused

    expect(receiver.forJob('job-r6b-1')).toBe(1);
    expect(receiver.forJob('job-r6b-2')).toBe(1);
    expect(store.getNotification('job-r6b-1')?.status).toBe('delivered');
    expect(store.getNotification('job-r6b-2')?.status).toBe('delivered');
  });

  it('test 7: listFailedNotifications() reports failed rows with a hasPhotoUrl flag and never the URL; it honours limit', () => {
    const store = makeStore();
    seed(store, 'job-r7-a', { status: 'failed', attempts: 3, lastError: 'fetch failed' });
    seed(store, 'job-r7-b', {
      status: 'failed',
      attempts: 0,
      lastError: 'photoUrl unavailable — record predates persisted-queue migration',
      withPhotoUrl: false,
    });
    seed(store, 'job-r7-c', { status: 'delivered', attempts: 1 });
    seed(store, 'job-r7-d', { status: 'retrying', attempts: 1 });

    const all = store.listFailedNotifications(10);
    expect(all.map((r) => r.jobId).sort()).toEqual(['job-r7-a', 'job-r7-b']);
    const a = all.find((r) => r.jobId === 'job-r7-a');
    const b = all.find((r) => r.jobId === 'job-r7-b');
    expect(a).toMatchObject({ jobId: 'job-r7-a', attempts: 3, lastError: 'fetch failed', hasPhotoUrl: true });
    expect(b?.hasPhotoUrl).toBe(false);
    expect(typeof a?.updatedAt).toBe('string');
    for (const row of all) {
      expect(Object.keys(row).sort()).toEqual(['attempts', 'hasPhotoUrl', 'jobId', 'lastError', 'updatedAt']);
      expect(JSON.stringify(row)).not.toContain('cdn.example');
    }

    expect(store.listFailedNotifications(1)).toHaveLength(1);
    // A limit that means nothing is clamped to 1, not turned into "all".
    expect(store.listFailedNotifications(0)).toHaveLength(1);
    expect(store.listFailedNotifications(Number.NaN)).toHaveLength(1);
  });

  it('test 8: the egress gate refused nothing in this file', () => {
    expect(gate.blockedCount).toBe(0);
    expect(gate.blockedHosts).toEqual([]);
  });
});
