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
// NOT-03 (Phase 17): the photo-delivery retry window, proved on a REAL
// LocalStore (temp file) against a REAL http.Server on 127.0.0.1.
//
// HONEST SCOPE. Production has no receiver (NOTIFY_WEBHOOK_URL is empty), so
// none of this was observed on production. A dead-then-alive loopback receiver
// is the only evidence there is, and it is evidence about the SHAPE (a row that
// outlives a short outage and is delivered exactly once), not about timing in
// the field.
//
// D-01 — nothing here may reach a third party. Three independent layers:
//   1. every NotificationService below gets its webhook URL as an EXPLICIT
//      third constructor argument (loopbackUrl() refuses anything that is not
//      127.0.0.1). getConfig() is never consulted for it: dotenv reads the
//      `.env` of the cwd, vitest's cwd is mirror-request, so the config value
//      in a test IS production's.
//   2. every photoUrl ends in `.jpg`, so resolveDisplayableImageUrl() returns
//      at its line 70 without a request. Without this, each attempt would first
//      fetch the guest's own photo URL — a bearer credential — from its host.
//   3. installLoopbackOnlyFetch() throws for any non-loopback hostname, for
//      BOTH egress paths. Test 0 proves it works; Test 1 requires it to have
//      refused nothing.
// The store is a file under os.tmpdir(); the production database is never
// opened.
// ---------------------------------------------------------------------------

let gate: LoopbackOnlyFetch;

beforeAll(() => {
  gate = installLoopbackOnlyFetch();
});

afterAll(() => {
  gate.restore();
});

// -- fixtures ---------------------------------------------------------------

interface Receiver {
  url: string;
  /** Every request that reached the receiver, by jobId, in arrival order. */
  requests: string[];
  /** Every 2xx the receiver sent, by jobId. */
  oks: string[];
  forJob(jobId: string): number;
  okFor(jobId: string): number;
}

interface Ctx {
  /** 1-based arrival number across all jobs. */
  n: number;
  jobId: string;
  /** Answer 200. */
  ok(): void;
  /** Destroy the socket: the client sees `fetch failed`. */
  die(): void;
}

const cleanups: Array<() => void | Promise<void>> = [];

afterEach(async () => {
  // Reverse order: services' stores and servers close before their directories go.
  while (cleanups.length > 0) await cleanups.pop()!();
});

async function startReceiver(handler: (ctx: Ctx) => void | Promise<void>): Promise<Receiver> {
  const requests: string[] = [];
  const oks: string[] = [];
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
      void handler({
        n: requests.length,
        jobId,
        ok: () => {
          oks.push(jobId);
          res.writeHead(200).end('ok');
        },
        die: () => req.socket.destroy(),
      });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  cleanups.push(
    () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  );
  return {
    url: `http://127.0.0.1:${port}/webhook/json`,
    requests,
    oks,
    forJob: (id) => requests.filter((r) => r === id).length,
    okFor: (id) => oks.filter((r) => r === id).length,
  };
}

function makeStore(): LocalStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-p17-notify-'));
  const store = new LocalStore(path.join(dir, 'test.sqlite'));
  cleanups.push(() => {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return store;
}

/** A real registration + queue_job + a due notification row — all through the real store. */
function seed(store: LocalStore, jobId: string, dueAt: number): void {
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
  store.enqueueNotification({ jobId, photoUrl: `https://cdn.example.invalid/${jobId}.jpg`, dueAt });
}

/**
 * Every webhook URL a NotificationService in this file receives goes through
 * here, and is passed as the EXPLICIT third constructor argument. Anything that
 * is not 127.0.0.1 throws before a service exists that could POST to it (D-01).
 * Services are built with a literal `new NotificationService(...)` at each use,
 * on purpose: the construction, and which store and URL it gets, stays visible
 * in the test that depends on it.
 */
function loopbackUrl(webhookUrl: string): string {
  if (new URL(webhookUrl).hostname !== '127.0.0.1') {
    throw new Error('test refused a non-loopback webhook URL (D-01)');
  }
  return webhookUrl;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Sweeps until `done` holds, with a hard bound. Running out of rounds THROWS
 * with what was observed: a loop that just ends is a green test that proved
 * nothing (Test 5).
 */
async function driveUntil(
  store: LocalStore,
  jobId: string,
  done: (status: string) => boolean,
  round: () => Promise<void>,
  maxRounds = 300,
): Promise<void> {
  for (let i = 0; i < maxRounds; i += 1) {
    await round();
    if (done(store.getNotification(jobId)?.status ?? '<no row>')) return;
    await sleep(10);
  }
  const rec = store.getNotification(jobId);
  throw new Error(
    `not delivered after ${maxRounds} rounds: status=${rec?.status ?? '<no row>'} attempts=${rec?.attempts ?? '?'}`,
  );
}

// -- tests ------------------------------------------------------------------

describe('NOT-03 — the retry window, on a real store and a real receiver', () => {
  it('test 0: the egress gate refuses non-loopback hosts and lets loopback through', async () => {
    const receiver = await startReceiver(({ ok }) => ok());
    const allowedBefore = gate.allowedCount;
    const blockedBefore = gate.blockedCount;

    // The host a real guest's share link lives on. Refused before any DNS or
    // socket: the path below is a placeholder, never a real token.
    await expect(fetch('https://fotoshare.co/i/abc')).rejects.toThrow(/loopbackOnlyFetch: refused/);
    // The measured prefix trick: this hostname STARTS WITH 127. and CONTAINS
    // 127.0.0.1, and must still be refused.
    await expect(fetch('http://127.0.0.1.evil.com/x')).rejects.toThrow(/refused/);
    // A target that is not a URL at all is refused, not waved through.
    await expect(fetch('not a url')).rejects.toThrow(/refused/);
    expect(gate.blockedCount - blockedBefore).toBe(3);
    expect(gate.blockedHosts.slice(-3)).toEqual(['fotoshare.co', '127.0.0.1.evil.com', '<unparseable>']);

    const res = await fetch(receiver.url.replace('/webhook/json', '/x.jpg'), { method: 'POST', body: '{}' });
    expect(res.status).toBe(200);
    expect(gate.allowedCount - allowedBefore).toBe(1);
    expect(gate.blockedCount - blockedBefore).toBe(3);

    // `[::1]` keeps its brackets in URL.hostname; it is in the set WITH them,
    // so this is let through (and then fails to connect, which is not ours).
    const allowed6 = gate.allowedCount;
    await expect(fetch('http://[::1]:1/x')).rejects.not.toThrow(/loopbackOnlyFetch/);
    expect(gate.allowedCount - allowed6).toBe(1);
    // 127.0.0.2 is deliberately NOT in the set.
    await expect(fetch('http://127.0.0.2:1/x')).rejects.toThrow(/refused/);
    // The credential-bearing part of a target is never echoed.
    expect(gate.blockedHosts.join(' ')).not.toContain('/i/');
  });

  it('test 1 (tracer): a row that the receiver refuses three times is delivered once, with two services racing on one store', async () => {
    const blockedBefore = gate.blockedCount;
    // Three destroyed sockets, then healthy. The shape of a receiver that is
    // restarting, which is what a window longer than 3 s is for.
    const receiver = await startReceiver(({ n, ok, die }) => (n <= 3 ? die() : ok()));
    const store = makeStore();
    seed(store, 'job-t1', Date.now());

    const opts = { fetchTimeoutMs: 500 };
    const serviceA = new NotificationService(6, store, loopbackUrl(receiver.url), { ...opts, baseDelayMs: 5 });
    const serviceB = new NotificationService(6, store, loopbackUrl(receiver.url), { ...opts, baseDelayMs: 5 });

    await driveUntil(
      store,
      'job-t1',
      (s) => s === 'delivered',
      async () => {
        // Overlap: B starts while A's fetch is still in the air.
        const a = serviceA.sweep();
        const b = serviceB.sweep();
        await Promise.all([a, b]);
      },
    );

    const rec = store.getNotification('job-t1')!;
    expect(rec.status).toBe('delivered');
    expect(rec.attempts).toBeGreaterThan(3);
    expect(receiver.requests).toHaveLength(4);
    expect(receiver.oks).toEqual(['job-t1']);
    // Nothing non-loopback was even attempted, on either egress path.
    expect(gate.blockedCount - blockedBefore).toBe(0);
  });

  it('test 2 (control): the OLD configuration fails the same row at attempts === 3 with "fetch failed"', async () => {
    // Same receiver shape. If this did not fail, test 1 would be green merely
    // because the receiver is easy, not because the window got longer.
    const receiver = await startReceiver(({ n, ok, die }) => (n <= 3 ? die() : ok()));
    const store = makeStore();
    seed(store, 'job-t2', Date.now());
    const service = new NotificationService(2, store, loopbackUrl(receiver.url), { fetchTimeoutMs: 500, baseDelayMs: 1 });

    await driveUntil(
      store,
      'job-t2',
      (s) => s === 'failed',
      () => service.sweep(),
    );

    const rec = store.getNotification('job-t2')!;
    expect(rec.status).toBe('failed');
    expect(rec.attempts).toBe(3);
    expect(rec.lastError).toBe('fetch failed');
    // It never got as far as the receiver coming back.
    expect(receiver.oks).toEqual([]);
  });

  it('test 3: the default schedule is 5/10/20/40/80/160 s, 315 s over 7 attempts', async () => {
    // Real timers, but the row is made due by hand each step, so no test waits
    // 160 seconds. The gap is read back from the dueAt the service itself wrote.
    const receiver = await startReceiver(({ die }) => die());
    const store = makeStore();
    const service = new NotificationService(6, store, loopbackUrl(receiver.url), { fetchTimeoutMs: 500, baseDelayMs: 5000 });
    seed(store, 'job-t3', Date.now() - 1);

    const expected = [5000, 10000, 20000, 40000, 80000, 160000];
    const gaps: number[] = [];
    for (let attempts = 0; attempts < 6; attempts += 1) {
      if (attempts > 0) {
        store.saveNotification({ jobId: 'job-t3', status: 'retrying', attempts, dueAt: Date.now() - 1 });
      }
      const before = Date.now();
      await service.sweep();
      const rec = store.getNotification('job-t3')!;
      expect(rec.status).toBe('retrying');
      expect(rec.attempts).toBe(attempts + 1);
      const gap = rec.dueAt! - before;
      expect(Math.abs(gap - expected[attempts])).toBeLessThanOrEqual(300);
      gaps.push(gap);
    }
    expect(gaps.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(300000);

    // The seventh failure is terminal: 1 + 6 = 7 attempts, and no more.
    store.saveNotification({ jobId: 'job-t3', status: 'retrying', attempts: 6, dueAt: Date.now() - 1 });
    await service.sweep();
    const last = store.getNotification('job-t3')!;
    expect(last.status).toBe('failed');
    expect(last.attempts).toBe(7);
  });

  it('test 4 (D-03): a delivered row and a failed row cannot be re-armed by enqueueNotification()', async () => {
    const okReceiver = await startReceiver(({ ok }) => ok());
    const store = makeStore();
    seed(store, 'job-t4d', Date.now() - 1);
    const delivering = new NotificationService(6, store, loopbackUrl(okReceiver.url), { fetchTimeoutMs: 500, baseDelayMs: 5 });
    await delivering.sweep();
    expect(store.getNotification('job-t4d')!.status).toBe('delivered');
    const deliveredAttempts = store.getNotification('job-t4d')!.attempts;

    // The duplicate / replayed file_upload event D-05 exists to survive.
    store.enqueueNotification({ jobId: 'job-t4d', photoUrl: 'https://cdn.example.invalid/job-t4d.jpg', dueAt: Date.now() });
    expect(store.getNotification('job-t4d')!.status).toBe('delivered');
    expect(store.getNotification('job-t4d')!.attempts).toBe(deliveredAttempts);
    await delivering.sweep();
    expect(okReceiver.forJob('job-t4d')).toBe(1);

    // And a row that ran out of retries. maxRetries 0 makes the first failure terminal.
    const deadReceiver = await startReceiver(({ die }) => die());
    seed(store, 'job-t4f', Date.now() - 1);
    const failing = new NotificationService(0, store, loopbackUrl(deadReceiver.url), { fetchTimeoutMs: 500, baseDelayMs: 5 });
    await failing.sweep();
    expect(store.getNotification('job-t4f')!.status).toBe('failed');
    const seen = deadReceiver.requests.length;
    store.enqueueNotification({ jobId: 'job-t4f', photoUrl: 'https://cdn.example.invalid/job-t4f.jpg', dueAt: Date.now() });
    expect(store.getNotification('job-t4f')!.status).toBe('failed');
    expect(store.getNotification('job-t4f')!.attempts).toBe(1);
    await failing.sweep();
    expect(deadReceiver.requests.length).toBe(seen);
  });

  it('test 5: running out of rounds is a FAILURE with the observed state, never a quiet pass', async () => {
    const receiver = await startReceiver(({ die }) => die());
    const store = makeStore();
    seed(store, 'job-t5', Date.now() - 1);
    const service = new NotificationService(6, store, loopbackUrl(receiver.url), { fetchTimeoutMs: 500, baseDelayMs: 5000 });

    await expect(
      driveUntil(
        store,
        'job-t5',
        (s) => s === 'delivered',
        () => service.sweep(),
        3,
      ),
    ).rejects.toThrow(/not delivered after 3 rounds: status=retrying attempts=1/);
  });

  it('test 6: two sweeps with OVERLAPPING snapshots — the second claim on a row the other sweep already delivered returns false, and the guest is sent exactly one photo', async () => {
    // Why TWO rows. With one row, B's getDueNotifications() no longer lists it
    // (A already pushed dueAt into the future), so B never calls
    // claimNotification() on it and a single-row test cannot tell a deleted
    // claim from a loosened predicate. Here A's snapshot is [r1, r2], B takes
    // r2 whole while A is parked inside r1's fetch, and A then reaches r2 from
    // a snapshot that is now stale — the one situation in which the claim
    // predicate, and nothing else, is what prevents a second send.
    const r1 = 'job-t6a';
    const r2 = 'job-t6b';
    let releaseR1!: () => void;
    const r1Gate = new Promise<void>((resolve) => (releaseR1 = resolve));
    let r1Arrived!: () => void;
    const r1InFlight = new Promise<void>((resolve) => (r1Arrived = resolve));

    const receiver = await startReceiver(async ({ jobId, ok }) => {
      if (jobId === r1) {
        r1Arrived();
        await r1Gate; // held by the test, not by a timer
      }
      ok();
    });

    const store = makeStore();
    const base = Date.now();
    seed(store, r1, base - 20); // r1 sorts first in A's snapshot
    seed(store, r2, base - 10);

    // Record every claim and its real outcome; behaviour is untouched.
    const claimLog: Array<{ jobId: string; result: boolean }> = [];
    const realClaim = store.claimNotification.bind(store);
    store.claimNotification = (jobId, now, leaseUntil) => {
      const result = realClaim(jobId, now, leaseUntil);
      claimLog.push({ jobId, result });
      return result;
    };

    const opts = { fetchTimeoutMs: 5000, claimLeaseMs: 60000, baseDelayMs: 5 };
    const serviceA = new NotificationService(6, store, loopbackUrl(receiver.url), opts);
    const serviceB = new NotificationService(6, store, loopbackUrl(receiver.url), opts);

    // (1) A snapshots [r1, r2], claims r1, and parks inside r1's fetch.
    const sweepA = serviceA.sweep();
    await r1InFlight; // a promise, not a delay: A is genuinely in a real request

    // (2) B runs to completion: snapshot [r2], claim, deliver.
    await serviceB.sweep();
    // Without this, step (4) would not be a cross-claim and the test would be
    // green for the wrong reason.
    expect(store.getNotification(r2)!.status).toBe('delivered');

    // (3) A is really parked: the receiver has exactly one request for r1.
    expect(receiver.forJob(r1)).toBe(1);

    // (3b) Take away the OTHER guard, so this test is about the status
    // predicate and not about a clock. Measured: a delivered row keeps the
    // lease deadline its claim wrote into dueAt (saveNotification() does not
    // touch dueAt when none is given), and A's `now` was fixed before B's
    // claim, so A's claim on r2 fails the `dueAt <= ?` clause on its own — the
    // `status IN (...)` list would never be the thing that said no, and
    // loosening it would leave this test green. Rewinding dueAt is the state
    // every delivered row reaches once its lease has lapsed, i.e. the normal
    // steady state; from there only the status predicate stands between the
    // guest and a second photo.
    store.saveNotification({ jobId: r2, status: 'delivered', attempts: store.getNotification(r2)!.attempts, dueAt: 1 });
    expect(store.getNotification(r2)!.dueAt).toBe(1);

    // (4) Open the gate. A finishes r1, then walks on to r2 in its OWN snapshot.
    releaseR1();
    await sweepA;
    expect(claimLog).toContainEqual({ jobId: r2, result: false });

    // (5) One photo each.
    expect(receiver.forJob(r2)).toBe(1);
    expect(receiver.forJob(r1)).toBe(1);
    expect(receiver.okFor(r2)).toBe(1);
    expect(store.getNotification(r1)!.status).toBe('delivered');
  });

  it('test 7: across the whole file the gate refused only the probes test 0 made on purpose', () => {
    // The four refusals are test 0's deliberate probes (three, then 127.0.0.2).
    // Any further entry means a service in some other test tried to leave the
    // machine.
    expect(gate.blockedHosts).toEqual(['fotoshare.co', '127.0.0.1.evil.com', '<unparseable>', '127.0.0.2']);
  });
});
