import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import { DBPoller } from '../src/ingestion/dbPoller';
import { buildHealthReport, type HealthDeps } from '../src/ops/healthRoute';

// ---------------------------------------------------------------------------
// OBS-04 (audit H6), the poller half: DBPoller keeps its OWN "last completed
// poll" record, and /health reads that - never the stored cursor.
//
// Spy harness copied from db-poller.test.ts (lines 8-21 there say why): the
// driver is loaded by a lazy runtime require(), which vi.mock cannot intercept,
// so the REAL mysql2/promise module object is fetched through createRequire and
// its createPool export is spied on directly.
//
// Fake timers drive the poll loop. start() runs one cycle immediately and then
// a setInterval; the cases advance the clock instead of sleeping.
// ---------------------------------------------------------------------------
const nodeRequire = createRequire(import.meta.url);
const mysql2Promise = nodeRequire('mysql2/promise');

const INTERVAL_MS = 3000;
const T0 = new Date('2026-10-06T00:00:00.000Z').getTime();
const OLD_CURSOR = '2026-01-01T00:00:00.000Z';

const DB = { host: 'db-host.internal', port: 3306, database: 'regdb', user: 'secret_user', password: 'pw-123-secret' };

describe('DBPoller status (OBS-04)', () => {
  let dir: string;
  let store: LocalStore;
  let queryMock: ReturnType<typeof vi.fn>;
  let createPoolMock: ReturnType<typeof vi.spyOn>;
  let poller: DBPoller | undefined;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'db-poller-status-'));
    store = new LocalStore(path.join(dir, 'test.sqlite'));
    queryMock = vi.fn().mockResolvedValue([[]]);
    const getConnection = vi.fn().mockResolvedValue({ query: queryMock, release: vi.fn() });
    createPoolMock = vi.spyOn(mysql2Promise, 'createPool').mockReturnValue({
      getConnection,
      end: vi.fn().mockResolvedValue(undefined),
    });
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    poller = undefined;
  });

  afterEach(() => {
    // stop() first: a setInterval left alive would run into the next case.
    poller?.stop();
    vi.useRealTimers();
    vi.restoreAllMocks();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function make(db = DB): DBPoller {
    poller = new DBPoller(INTERVAL_MS, 50, store, db);
    return poller;
  }

  /** Let the in-flight cycle settle, then move the clock by one interval. */
  async function settle(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
  }
  async function tick(): Promise<void> {
    await vi.advanceTimersByTimeAsync(INTERVAL_MS);
  }

  const ROW = {
    id: 'reg-1',
    name: 'Nguyen Van A',
    email: 'a@example.com',
    phone: '0900000000',
    mode: 'photo',
    registered_at: '2026-10-06T00:00:01.000Z',
  };

  it('Test 1: every zero-row cycle moves lastSuccessAt forward, and none counts as a failure', async () => {
    const p = make();
    p.start();
    await settle();
    const first = p.getStatus().lastSuccessAt;
    expect(first).toBe(T0);

    await tick();
    const second = p.getStatus().lastSuccessAt;
    await tick();
    const third = p.getStatus().lastSuccessAt;

    expect(second).toBe(T0 + INTERVAL_MS);
    expect(third).toBe(T0 + 2 * INTERVAL_MS);
    expect(p.getStatus().consecutiveFailures).toBe(0);
    expect(p.getStatus().state).toBe('running');
  });

  it('Test 2: a failed FIRST cycle is not a success, and the next good cycle recovers', async () => {
    // doPoll() catches its own errors, so start()'s .then() runs even here. A
    // stamp taken in that callback would make lastSuccessAt non-null right now.
    queryMock.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));
    const p = make();
    p.start();
    await settle();
    expect(p.getStatus().lastSuccessAt).toBeNull();
    expect(p.getStatus().consecutiveFailures).toBe(1);

    await tick();
    expect(p.getStatus().consecutiveFailures).toBe(0);
    expect(p.getStatus().lastSuccessAt).toBe(T0 + INTERVAL_MS);
  });

  it('Test 2b: a failure after a success keeps the old stamp and counts', async () => {
    const p = make();
    p.start();
    await settle();
    expect(p.getStatus().lastSuccessAt).toBe(T0);

    queryMock.mockRejectedValueOnce(new Error('gone away'));
    await tick();
    expect(p.getStatus().lastSuccessAt).toBe(T0);
    expect(p.getStatus().consecutiveFailures).toBe(1);

    queryMock.mockRejectedValueOnce(new Error('gone away'));
    await tick();
    expect(p.getStatus().consecutiveFailures).toBe(2);

    await tick();
    expect(p.getStatus().consecutiveFailures).toBe(0);
    expect(p.getStatus().lastSuccessAt).toBe(T0 + 3 * INTERVAL_MS);
  });

  it('Test 3: a driver/pool that cannot be created reports unavailable and never a success', () => {
    createPoolMock.mockImplementation(() => {
      throw new Error('x');
    });
    const p = make();
    p.start();
    expect(p.getStatus().state).toBe('unavailable');
    expect(p.getStatus().lastSuccessAt).toBeNull();
  });

  it('Test 4: no DB_USER reports disabled and never touches the driver', () => {
    const p = make({ ...DB, user: '' });
    p.start();
    expect(p.getStatus().state).toBe('disabled');
    expect(p.getStatus().lastSuccessAt).toBeNull();
    expect(createPoolMock).not.toHaveBeenCalled();
  });

  it('Test 5: an ingest that throws is a failed cycle, not a success', async () => {
    queryMock.mockResolvedValue([[ROW]]);
    vi.spyOn(store, 'ingestRegistration').mockImplementation(() => {
      throw new Error('disk I/O error');
    });
    const p = make();
    p.start();
    await settle();
    expect(p.getStatus().consecutiveFailures).toBe(1);
    expect(p.getStatus().lastSuccessAt).toBeNull();
    // The cursor stays put so the row is read again - the existing exactly-once rule.
    expect(store.getCursor('registrations') ?? null).toBeNull();
  });

  it('Test 5b: a cycle that ingests rows stamps lastSuccessAt (the second success point)', async () => {
    queryMock.mockResolvedValue([[ROW]]);
    const p = make();
    p.start();
    await settle();
    expect(p.getStatus().lastSuccessAt).toBe(T0);
    expect(p.getStatus().consecutiveFailures).toBe(0);
    expect(store.getCursor('registrations')).toBe(ROW.registered_at);
  });

  it('Test 6: a cursor that does not move over five empty cycles is NOT an alarm - on a real LocalStore', async () => {
    store.setCursor('registrations', OLD_CURSOR);
    const p = make();
    p.start();
    await settle();
    for (let i = 0; i < 4; i += 1) await tick();

    // Half one: the cursor really did sit still, and the poller really did keep succeeding.
    expect(store.getCursor('registrations')).toBe(OLD_CURSOR);
    expect(p.getStatus().lastSuccessAt).toBe(T0 + 4 * INTERVAL_MS);

    // Half two: /health built from the same status says nothing. uptime is huge
    // on purpose, so the start-up grace cannot be what keeps the report quiet.
    const deps: HealthDeps = {
      store: {
        getBoothState: () => 'IDLE',
        countQueueJobsByStatus: () => ({}),
        countNotificationsByStatus: () => ({}),
        getOldestInFlightJob: () => undefined,
        countCompletedWithoutNotification: () => 0,
        countCompletedWithoutEventPhoto: () => 0,
        countResolvedPendingPrintsWithoutPhotoUrl: () => 0,
        countCompletedWithUnknownCompletionTime: () => 0,
        countFailedJobs: () => 0,
        countSessionsWithoutProcessingStart: () => 0,
        getRecentResolvedPrintPhotoFlags: () => [],
      },
      agent: { isAgentOnline: () => true },
      config: {
        CMS_IP_WHITELIST: [],
        WEBHOOK_HMAC_SECRET: 'a'.repeat(64),
        NOTIFY_WEBHOOK_URL: 'http://127.0.0.1:3001/webhook/json',
        ALERT_WEBHOOK_URL: 'http://127.0.0.1:3003/alert',
        HEALTH_RECONCILE_GRACE_MS: 300_000,
        HEALTH_RECONCILE_LOOKBACK_MS: 86_400_000,
        PHOTO_STREAK_THRESHOLD: 3,
      },
      nodeEnv: 'production',
      uptimeSeconds: () => 100_000,
      now: () => Date.now(),
      ingestion: p,
    };
    const report = buildHealthReport(deps);
    expect(report.status).toBe('ok');
    expect(report.warnings.filter((w) => /ingestion/i.test(w))).toEqual([]);
  });

  it('Test 7 (control): the status carries four scalars and nothing that identifies the database', async () => {
    queryMock.mockRejectedValue(new Error(`connect ECONNREFUSED ${DB.host}:3306 for ${DB.user} using ${DB.password}`));
    const p = make();
    p.start();
    await settle();
    expect(p.getStatus().consecutiveFailures).toBe(1);

    const status = p.getStatus();
    expect(Object.keys(status).sort()).toEqual(['consecutiveFailures', 'intervalMs', 'lastSuccessAt', 'reconcileRecovered', 'state', 'viewMissingColumns']);
    expect(Object.values(status).filter((v) => typeof v === 'string')).toEqual([status.state]);
    const raw = JSON.stringify(status);
    for (const secret of [DB.host, DB.user, DB.password, DB.database, 'ECONNREFUSED']) {
      expect(raw).not.toContain(secret);
    }
  });
});
