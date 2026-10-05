import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import { NotificationService, notifyLogger } from '../src/notifications/notificationService';
import { installLoopbackOnlyFetch, type LoopbackOnlyFetch } from './helpers/loopbackOnlyFetch';

// ---------------------------------------------------------------------------
// NOT-05 (Phase 17, D-07): the alert channel and the guest-photo channel are
// two channels, and nothing crosses between them in either direction.
//
// WHY THIS FILE EXISTS. A guest's share URL (fotoshare.co/i/<7 characters>) is
// a bearer credential for one real person's photo: whoever holds the URL holds
// the photo. The operator's alert receiver is not necessarily the slideshow
// receiver, and may be a third party. "Photo URLs never go to the alert
// receiver" written as a sentence in a comment is not a gate; this file, with
// two static gates in the plan's Task 1, turns that sentence into FOUR checks
// for ONE boundary:
//
//   static, direction 1   viewHealthProbe.ts (comments stripped) must not
//                         contain the photo webhook's key name;
//   static, direction 2   notificationService.ts (comments stripped) must not
//                         contain ALERT_WEBHOOK_URL;
//   behaviour, direction 1  the alert that goes onto the wire carries exactly
//                         four keys and none of the guest strings (test 1);
//   behaviour, direction 2  the photo payload carries exactly five keys and
//                         reaches only the photo receiver (test 2).
//
// WHAT IS COMPARED. The raw request body that a real http.Server received, and
// the SORTED key set compared by equality. `toContain` could not catch an
// EXTRA key, and an extra key is the shape this incident would take.
//
// WHAT THESE CHECKS CANNOT PROVE. They show that no branch TODAY puts a guest
// field into AlertPayload.message. They cannot show that a FUTURE MySQL
// err.message never contains row data: message is built from err.message, and
// that text is produced upstream. Measured while writing this file: MySQL's
// ER_NO_SUCH_USER message carries the definer's account name as 'user'@'host',
// so even today an alert body can legitimately contain an '@'. That is a
// backend account, not a guest, which is why the '@' check applies to the other
// two paths only; but it shows err.message is upstream content, not ours.
//
// D-01 — nothing here reaches a third party. Both receivers bind 127.0.0.1 on
// an ephemeral port; installLoopbackOnlyFetch() refuses any other host and the
// run must end with blockedCount === 0; every photoUrl in the store ends in
// `.jpg` so resolveDisplayableImageUrl() forms no request; the store is a file
// under os.tmpdir(); the pool is injected (CLAUDE.md: never the real backend
// DB); and a webhook URL reaches NotificationService only as its explicit third
// constructor argument.
// ---------------------------------------------------------------------------

const nodeRequire = createRequire(import.meta.url);
const mysql2Promise = nodeRequire('mysql2/promise');

let gate: LoopbackOnlyFetch;

beforeAll(() => {
  gate = installLoopbackOnlyFetch();
});

afterAll(() => {
  expect(gate.blockedCount).toBe(0);
  gate.restore();
});

// -- fixtures ---------------------------------------------------------------

const ALERT_KEYS = ['message', 'severity', 'source', 'timestamp'];
const PHOTO_KEYS = ['guestName', 'jobId', 'mode', 'photoUrl', 'timestamp'];

/** Strings that must never appear on the alert wire. */
const FORBIDDEN_ON_ALERT_WIRE = ['photoUrl', 'guestName', 'fotoshare', 'cdn-bz-op', 'Sentinel', 'SENTINEL', 'sentinel'];

interface Receiver {
  url: string;
  port: number;
  bodies: string[];
}

const cleanups: Array<() => void | Promise<void>> = [];

afterEach(async () => {
  vi.restoreAllMocks();
  while (cleanups.length > 0) await cleanups.pop()!();
});

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function waitFor(cond: () => boolean, rounds = 300): Promise<void> {
  for (let i = 0; i < rounds && !cond(); i += 1) await sleep(10);
}

async function startReceiver(label: string): Promise<Receiver> {
  const bodies: string[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      bodies.push(Buffer.concat(chunks).toString('utf8'));
      res.writeHead(200).end('ok');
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
  return { url: `http://127.0.0.1:${port}/${label}`, port, bodies };
}

/**
 * Both receivers, on two DIFFERENT ports. If they were the same port, every
 * "A received it, B did not" comparison below would be meaningless, so this
 * THROWS (the calling test fails) rather than letting such a run pass.
 */
async function twoReceivers(): Promise<{ alert: Receiver; photo: Receiver }> {
  const alert = await startReceiver('alert');
  const photo = await startReceiver('photo');
  if (alert.port === photo.port) {
    throw new Error('the alert receiver and the photo receiver share a port: every isolation comparison is void');
  }
  return { alert, photo };
}

/**
 * A store holding a real guest, a real queue_job and a pending notification
 * whose strings are sentinels. The alert probe shares this store, so a probe
 * that ever pulled guest data into an alert would put these strings on the wire.
 */
function makeStoreWithGuest(): LocalStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-p17-alert-iso-'));
  const store = new LocalStore(path.join(dir, 'test.sqlite'));
  cleanups.push(() => {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const now = Date.now();
  store.ingestRegistration({
    id: 'job-sentinel',
    name: 'Sentinel Guest',
    email: 'sentinel@example.invalid',
    phone: '',
    mode: 'print',
    registered_at: '2026-09-01 10:00:00.000000',
    received_at: now,
    queued_at: now,
  });
  store.enqueueNotification({
    jobId: 'job-sentinel',
    photoUrl: 'https://fotoshare.example/i/SENTINEL.jpg',
    dueAt: now,
  });
  return store;
}

const BROKEN_PATHS = [
  {
    name: 'ER_VIEW_INVALID',
    allowsAt: false,
    arrange(queryMock: ReturnType<typeof vi.fn>) {
      queryMock.mockRejectedValue(
        mysqlError(
          'ER_VIEW_INVALID',
          "View 'registrations' references invalid table(s) or column(s) or function(s) or definer/invoker of view lack rights to use them",
        ),
      );
    },
  },
  {
    name: 'ER_NO_SUCH_USER',
    // MySQL's real message embeds the definer account as 'user'@'host'.
    allowsAt: true,
    arrange(queryMock: ReturnType<typeof vi.fn>) {
      queryMock.mockRejectedValue(
        mysqlError('ER_NO_SUCH_USER', "The user specified as a definer ('svc_user'@'db-host.example.invalid') does not exist"),
      );
    },
  },
  {
    name: 'COUNT(*) vs COUNT(DISTINCT registered_at) mismatch',
    allowsAt: false,
    arrange(queryMock: ReturnType<typeof vi.fn>) {
      queryMock.mockImplementation((sql: string) =>
        Promise.resolve(
          typeof sql === 'string' && sql.includes('registrations_name_audit')
            ? [[]]
            : [[{ total: 9, distinct_registered_at: 4 }]],
        ),
      );
    },
  },
] as const;

function mysqlError(code: string, message: string): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}

/**
 * Loads a FRESH copy of viewHealthProbe.ts under an explicit environment, so
 * the probe resolves its URL from config exactly as production does. This is
 * what lets "no fallback" and "the right key is read" be observed: both keys
 * are in the process environment, pointing at different receivers, and the
 * test sees which one the probe chose.
 */
function setChannelEnv(env: { alert: string; photo: string }): void {
  const keys = ['ALERT_WEBHOOK_URL', 'NOTIFY_WEBHOOK_URL'] as const;
  const saved = keys.map((k) => [k, Object.prototype.hasOwnProperty.call(process.env, k) ? process.env[k] : undefined] as const);
  // Set to '' rather than deleting: dotenv does not override a key that is
  // present, so '' stays '' even if the cwd's .env names a value.
  process.env.ALERT_WEBHOOK_URL = env.alert;
  process.env.NOTIFY_WEBHOOK_URL = env.photo;
  cleanups.push(() => {
    for (const [k, v] of saved) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  vi.resetModules();
}

async function loadProbeModule(env: { alert: string; photo: string }) {
  setChannelEnv(env);
  return import('../src/ops/viewHealthProbe');
}

/**
 * The same for the photo side: a fresh NotificationService module that reads
 * config with BOTH keys present, so a leak that read ALERT_WEBHOOK_URL out of
 * config (not out of its constructor argument) would be observable.
 */
async function loadServiceModule(env: { alert: string; photo: string }) {
  setChannelEnv(env);
  return import('../src/notifications/notificationService');
}

describe('NOT-05 — two channels, nothing crosses in either direction', () => {
  let queryMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    queryMock = vi.fn();
    vi.spyOn(mysql2Promise, 'createPool').mockReturnValue({
      getConnection: vi.fn().mockResolvedValue({ query: queryMock, release: vi.fn() }),
      end: vi.fn().mockResolvedValue(undefined),
    });
  });

  /** Starts a probe, waits for `expected` bodies on `receiver`, then lets the cycle settle. */
  async function runProbe(
    mod: Awaited<ReturnType<typeof loadProbeModule>>,
    store: LocalStore,
    receiver: Receiver,
    expected: number,
  ): Promise<void> {
    vi.spyOn(mod.opsLogger, 'error').mockImplementation(() => mod.opsLogger);
    const probe = new mod.ViewHealthProbe({
      intervalMs: 1_000_000,
      dbConfig: { host: 'h', port: 3306, database: 'd', user: 'u', password: 'pw' },
      fetchTimeoutMs: 2000,
      store,
    });
    probe.start();
    await waitFor(() => receiver.bodies.length >= expected);
    // runOnce() sets its interval timer only after it resolves; let it, then stop.
    await sleep(60);
    probe.stop();
  }

  it('test 5: the two receivers are on different ports, both on 127.0.0.1', async () => {
    const { alert, photo } = await twoReceivers();
    expect(alert.port).not.toBe(photo.port);
    expect(new URL(alert.url).hostname).toBe('127.0.0.1');
    expect(new URL(photo.url).hostname).toBe('127.0.0.1');
  });

  for (const broken of BROKEN_PATHS) {
    it(`test 1 (guest data does not enter the alert channel): ${broken.name} reaches ONLY the alert receiver, with exactly four keys and no guest string`, async () => {
      const { alert, photo } = await twoReceivers();
      // BOTH keys are configured, pointing at different receivers.
      const mod = await loadProbeModule({ alert: alert.url, photo: photo.url });
      const store = makeStoreWithGuest();
      broken.arrange(queryMock);

      await runProbe(mod, store, alert, 1);

      expect(alert.bodies).toHaveLength(1);
      expect(photo.bodies).toHaveLength(0);

      const raw = alert.bodies[0];
      expect(Object.keys(JSON.parse(raw)).sort()).toEqual(ALERT_KEYS);
      for (const forbidden of FORBIDDEN_ON_ALERT_WIRE) {
        expect(raw, `alert body contains "${forbidden}"`).not.toContain(forbidden);
      }
      if (!broken.allowsAt) expect(raw).not.toContain('@');
    });
  }

  it('test 2 (alert does not enter the photo channel): a due notification goes to the photo receiver only, with exactly five keys', async () => {
    const { alert, photo } = await twoReceivers();
    const store = makeStoreWithGuest();
    // BOTH keys are in the environment, pointing at different receivers.
    const svc = await loadServiceModule({ alert: alert.url, photo: photo.url });
    const service = new svc.NotificationService(6, store, photo.url, { fetchTimeoutMs: 500, baseDelayMs: 5 });

    await service.sweep();

    expect(photo.bodies).toHaveLength(1);
    expect(alert.bodies).toHaveLength(0);
    const body = JSON.parse(photo.bodies[0]);
    expect(Object.keys(body).sort()).toEqual(PHOTO_KEYS);
    expect(body.jobId).toBe('job-sentinel');
    // Delivered: the row is terminal, so the store agrees with the wire.
    expect(store.getNotification('job-sentinel')?.status).toBe('delivered');
  });

  it('test 3 (property (a) at the body level): the alert still arrives when the photo webhook is the empty string, and the photo path produces no notification row', async () => {
    const { alert, photo } = await twoReceivers();
    const mod = await loadProbeModule({ alert: alert.url, photo: '' });
    const store = makeStoreWithGuest();
    // A second guest, so "no notification row" below is about the empty URL and
    // not about a missing registration.
    const now = Date.now();
    store.ingestRegistration({
      id: 'job-nophoto',
      name: 'Sentinel Other',
      email: 'other-sentinel@example.invalid',
      phone: '',
      mode: 'print',
      registered_at: '2026-09-01 10:01:00.000000',
      received_at: now,
      queued_at: now,
    });
    BROKEN_PATHS[0].arrange(queryMock);
    const skipWarn = vi.spyOn(notifyLogger, 'warn').mockImplementation(() => notifyLogger);

    await runProbe(mod, store, alert, 1);
    const photoService = new NotificationService(6, store, '', { fetchTimeoutMs: 500, baseDelayMs: 5 });
    await photoService.sendPhotoLink('job-nophoto', 'https://cdn.example.invalid/job-nophoto.jpg');

    // The alert arrived with the photo channel empty...
    expect(alert.bodies).toHaveLength(1);
    expect(Object.keys(JSON.parse(alert.bodies[0])).sort()).toEqual(ALERT_KEYS);
    // ...and the photo channel took its skip branch: no row, and the line says why.
    expect(store.getNotification('job-nophoto')).toBeUndefined();
    expect(
      skipWarn.mock.calls.filter((a: unknown[]) => typeof a[0] === 'string' && a[0].includes('NOTIFY_WEBHOOK_URL is not configured')),
    ).toHaveLength(1);
    expect(photo.bodies).toHaveLength(0);
  });

  it('test 4: the alert key set and the photo key set share exactly one key, timestamp', () => {
    expect([...ALERT_KEYS].sort()).toHaveLength(4);
    expect([...PHOTO_KEYS].sort()).toHaveLength(5);
    const shared = ALERT_KEYS.filter((k) => PHOTO_KEYS.includes(k)).sort();
    expect(shared).toEqual(['timestamp']);
  });

  it('test 6 (no fallback): with ALERT_WEBHOOK_URL empty and the photo webhook SET, the photo receiver gets nothing and the probe takes its skip branch', async () => {
    const { alert, photo } = await twoReceivers();
    const mod = await loadProbeModule({ alert: '', photo: photo.url });
    const warn = vi.spyOn(mod.opsLogger, 'warn').mockImplementation(() => mod.opsLogger);
    vi.spyOn(mod.opsLogger, 'error').mockImplementation(() => mod.opsLogger);
    const store = makeStoreWithGuest();
    BROKEN_PATHS[0].arrange(queryMock);

    // Nothing is expected on either receiver, so wait for the cycle itself.
    const probe = new mod.ViewHealthProbe({
      intervalMs: 1_000_000,
      dbConfig: { host: 'h', port: 3306, database: 'd', user: 'u', password: 'pw' },
      fetchTimeoutMs: 2000,
      store,
    });
    probe.start();
    await waitFor(() => warn.mock.calls.some((a) => typeof a[0] === 'string' && a[0].includes('skipping alert')));
    await sleep(100);
    probe.stop();

    // The cycle really ran and really skipped, so the zero below is not vacuous.
    expect(
      warn.mock.calls.filter((a) => typeof a[0] === 'string' && a[0].includes('ALERT_WEBHOOK_URL is not configured')),
    ).toHaveLength(1);
    expect(photo.bodies).toHaveLength(0);
    expect(alert.bodies).toHaveLength(0);

    // The same, with the option passed as the empty string: an `||` fallback
    // that only fired on '' would survive the case above.
    warn.mockClear();
    const probe2 = new mod.ViewHealthProbe({
      intervalMs: 1_000_000,
      dbConfig: { host: 'h', port: 3306, database: 'd', user: 'u', password: 'pw' },
      alertWebhookUrl: '',
      fetchTimeoutMs: 2000,
      store,
    });
    probe2.start();
    await waitFor(() => warn.mock.calls.some((a) => typeof a[0] === 'string' && a[0].includes('skipping alert')));
    await sleep(100);
    probe2.stop();
    expect(photo.bodies).toHaveLength(0);
    expect(alert.bodies).toHaveLength(0);
  });

  it('test 7 (the key the probe reads is ALERT_WEBHOOK_URL): configured alone, it is what the probe POSTs to', async () => {
    const { alert } = await twoReceivers();
    const mod = await loadProbeModule({ alert: alert.url, photo: '' });
    const store = makeStoreWithGuest();
    BROKEN_PATHS[0].arrange(queryMock);

    await runProbe(mod, store, alert, 1);

    expect(alert.bodies).toHaveLength(1);
  });
});
