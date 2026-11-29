import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import { NotificationService } from '../src/notifications/notificationService';
import { installLoopbackOnlyFetch, type LoopbackOnlyFetch } from './helpers/loopbackOnlyFetch';

// ---------------------------------------------------------------------------
// NOT-04 (Phase 17): one sweep is bounded, and the guest still standing at the
// booth is not queued behind a backlog. Proved on a REAL LocalStore (temp
// file) and, for the timing claim, a REAL http.Server on 127.0.0.1 that never
// answers.
//
// D-01 — nothing here may reach a third party: every photoUrl ends in `.jpg`
// (so the image-resolve step returns before forming a request), every
// webhook URL is an explicit 127.0.0.1 constructor argument, and
// installLoopbackOnlyFetch() throws for any other host. The last test requires
// the gate to have refused nothing.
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-p17-limit-'));
  const store = new LocalStore(path.join(dir, 'test.sqlite'));
  cleanups.push(() => {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return store;
}

/**
 * A real registration + queue_job + notification row, through the real store.
 * `attempts`/`status`/`dueAt` are then written the way the sweeper itself
 * writes them (saveNotification), so the row is in a state production can reach.
 */
function seed(
  store: LocalStore,
  jobId: string,
  opts: { status?: string; attempts?: number; dueAt: number },
): void {
  store.ingestRegistration({
    id: jobId,
    name: `Guest ${jobId}`,
    email: `${jobId}@example.invalid`,
    phone: '',
    mode: 'print',
    registered_at: '2026-09-01 10:00:00.000000',
    received_at: opts.dueAt,
    queued_at: opts.dueAt,
  });
  store.enqueueNotification({ jobId, photoUrl: `https://cdn.example.invalid/${jobId}.jpg`, dueAt: opts.dueAt });
  if (opts.status !== undefined || opts.attempts !== undefined) {
    store.saveNotification({
      jobId,
      status: opts.status ?? 'pending',
      attempts: opts.attempts ?? 0,
      dueAt: opts.dueAt,
    });
  }
}

function loopbackUrl(webhookUrl: string): string {
  if (new URL(webhookUrl).hostname !== '127.0.0.1') {
    throw new Error('test refused a non-loopback webhook URL (D-01)');
  }
  return webhookUrl;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe('NOT-04 — LIMIT in the SQL, and an order that puts the booth guest first', () => {
  it('test 1: getDueNotifications() returns at most `limit` rows', () => {
    const store = makeStore();
    const now = Date.now();
    for (let i = 0; i < 20; i += 1) seed(store, `job-t1-${i}`, { dueAt: now - 1_000 });

    expect(store.getDueNotifications(now, 5)).toHaveLength(5);
    expect(store.getDueNotifications(now, 50)).toHaveLength(20);
  });

  it('test 2: a limit that means nothing is clamped to 1, never turned into "no limit"', () => {
    const store = makeStore();
    const now = Date.now();
    for (let i = 0; i < 20; i += 1) seed(store, `job-t2-${i}`, { dueAt: now - 1_000 });

    for (const bad of [0, -3, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(store.getDueNotifications(now, bad), `limit=${bad}`).toHaveLength(1);
    }
    // A limit nobody passed at all (a caller that predates the parameter).
    expect(store.getDueNotifications(now, undefined as unknown as number)).toHaveLength(1);
  });

  it('test 3: one sweep against a hung receiver costs `sweepLimit` requests, not one per due row', async () => {
    const store = makeStore();
    const now = Date.now();
    for (let i = 0; i < 20; i += 1) seed(store, `job-t3-${String(i).padStart(2, '0')}`, { dueAt: now - 1_000 });

    // A receiver that accepts the request and never answers.
    let received = 0;
    const server = http.createServer(() => {
      received += 1;
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          server.closeAllConnections();
          server.close(() => resolve());
        }),
    );
    const url = loopbackUrl(`http://127.0.0.1:${(server.address() as AddressInfo).port}/webhook/json`);

    const fetchTimeoutMs = 60;
    const service = new NotificationService(6, store, url, {
      fetchTimeoutMs,
      sweepLimit: 5,
      baseDelayMs: 60_000,
    });

    const started = Date.now();
    await service.sweep();
    const elapsed = Date.now() - started;
    await sleep(30);

    // The exact claim is measured in the store: exactly five rows were tried.
    // `received` can only corroborate it — the receiver shares this event loop,
    // so under a loaded parallel run the 60 ms abort can fire before a request's
    // bytes leave the socket, and a row the sweep DID try never reaches it
    // (seen as received=4 with five rows at attempts=1).
    const tried = store
      .getDueNotifications(Date.now() + 10 * 60_000, 100)
      .filter((r) => r.attempts === 1);
    expect(tried).toHaveLength(5);
    expect(received).toBeGreaterThan(0);
    expect(received).toBeLessThanOrEqual(5);
    // 5 sequential timeouts of 60 ms = 300 ms plus per-row SQLite writes;
    // unbounded it would be 20 x 60 = 1200 ms. The plan's bound was 6 x 60 =
    // 360 ms and measured flaky (361 ms on a quiet host: the overhead is ~12 ms
    // a row). 12 x is the midpoint between "bounded" (5 x) and "unbounded"
    // (20 x), so it still tells them apart without depending on host load; the
    // request count above is the exact claim, this is the corroboration.
    expect(elapsed).toBeLessThanOrEqual(12 * fetchTimeoutMs);

    // The fifteen rows the sweep did not take are exactly as they were.
    const untouched = store
      .getDueNotifications(Date.now(), 100)
      .filter((r) => r.attempts === 0);
    expect(untouched).toHaveLength(15);
  });

  it('test 4: a never-tried row is among the first rows, ahead of an older backlog of retried rows', () => {
    const store = makeStore();
    const now = Date.now();
    for (let i = 0; i < 20; i += 1) {
      seed(store, `job-t4-backlog-${String(i).padStart(2, '0')}`, {
        status: 'retrying',
        attempts: 2,
        dueAt: now - 60_000,
      });
    }
    seed(store, 'job-t4-booth', { dueAt: now });

    const picked = store.getDueNotifications(now, 5);
    expect(picked).toHaveLength(5);
    // With `ORDER BY dueAt ASC` alone this row is 21st of 21 and absent here.
    expect(picked[0]?.jobId).toBe('job-t4-booth');
    expect(picked[0]?.attempts).toBe(0);
  });

  it('test 5: the order does not starve the backlog — once the front group backs off, the next group is served', () => {
    const store = makeStore();
    const now = Date.now();
    for (let i = 0; i < 5; i += 1) seed(store, `job-t5-new-${i}`, { dueAt: now });
    for (let i = 0; i < 10; i += 1) {
      seed(store, `job-t5-old-${String(i).padStart(2, '0')}`, {
        status: 'retrying',
        attempts: 2,
        dueAt: now - 60_000,
      });
    }

    const roundOne = store.getDueNotifications(now, 5);
    expect(roundOne.map((r) => r.jobId).sort()).toEqual(
      ['job-t5-new-0', 'job-t5-new-1', 'job-t5-new-2', 'job-t5-new-3', 'job-t5-new-4'],
    );
    // What attemptDelivery() writes after a failed first attempt: attempts + 1
    // and a dueAt in the future (the backoff), so the row is not due this round.
    for (const r of roundOne) {
      store.saveNotification({ jobId: r.jobId, status: 'retrying', attempts: 1, dueAt: now + 5_000 });
    }

    const roundTwo = store.getDueNotifications(now, 5);
    expect(roundTwo).toHaveLength(5);
    expect(roundTwo.every((r) => r.attempts === 2)).toBe(true);
    for (const r of roundTwo) {
      store.saveNotification({ jobId: r.jobId, status: 'retrying', attempts: 3, dueAt: now + 10_000 });
    }

    // The other half of the backlog is reachable too.
    const roundThree = store.getDueNotifications(now, 5);
    expect(roundThree).toHaveLength(5);
    expect(roundThree.every((r) => r.attempts === 2)).toBe(true);
    const seen = new Set(roundTwo.map((r) => r.jobId));
    expect(roundThree.some((r) => seen.has(r.jobId))).toBe(false);
  });

  it('test 6 (D-03): enqueueNotification() still cannot re-arm a delivered or failed row', () => {
    const store = makeStore();
    const now = Date.now();
    seed(store, 'job-t6-delivered', { status: 'delivered', attempts: 1, dueAt: now - 1_000 });
    seed(store, 'job-t6-failed', { status: 'failed', attempts: 7, dueAt: now - 1_000 });

    store.enqueueNotification({
      jobId: 'job-t6-delivered',
      photoUrl: 'https://cdn.example.invalid/job-t6-delivered.jpg',
      dueAt: now,
    });
    store.enqueueNotification({
      jobId: 'job-t6-failed',
      photoUrl: 'https://cdn.example.invalid/job-t6-failed.jpg',
      dueAt: now,
    });

    expect(store.getNotification('job-t6-delivered')?.status).toBe('delivered');
    expect(store.getNotification('job-t6-delivered')?.attempts).toBe(1);
    expect(store.getNotification('job-t6-failed')?.status).toBe('failed');
    expect(store.getNotification('job-t6-failed')?.attempts).toBe(7);
    expect(store.getDueNotifications(now + 1_000, 100)).toHaveLength(0);
  });

  it('test 7: the egress gate refused nothing in this file', () => {
    expect(gate.blockedCount).toBe(0);
    expect(gate.blockedHosts).toEqual([]);
  });
});
