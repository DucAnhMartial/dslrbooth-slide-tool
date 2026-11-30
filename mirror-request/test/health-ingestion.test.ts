import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { buildHealthReport, type HealthDeps, type IngestionStatusSource } from '../src/ops/healthRoute';
import { createApp } from '../src/app';
import { getConfig } from '../src/config';
import { LocalStore } from '../src/state/localStore';
import { AgentServer } from '../src/agent/agentServer';
import { QueueService } from '../src/queue/queueService';

// ---------------------------------------------------------------------------
// OBS-04 (audit H6): /health must say so when ingestion is dead.
//
// Hole being closed: two branches in DBPoller.start() turn polling off for good
// and only write a log line, and a poller whose MySQL has died keeps returning
// from doPoll() normally, so before this nothing on /health ever mentioned the
// poller. The cases below are about `status`, not just `warnings`: a warning
// that lands in the list without moving `status` off 'ok' is a warning no
// monitor sees.
//
// The other half of the criterion is silence. Outside event hours the stored
// poll cursor never moves (it only advances for a NEW row) and ingestion is
// perfectly healthy; a /health that read the cursor would be red all night.
// That half is pinned in db-poller-status.test.ts against a real LocalStore.
//
// The fixtures reuse the two-builder discipline of health-endpoint.test.ts
// (copied, not imported): the suite does not typecheck test/, so a missing
// method on a hand-built store is a TypeError at runtime, not a compile error.
// ---------------------------------------------------------------------------

const CMS_IP = '192.168.12.40';
const LOOPBACK_WEBHOOK = 'http://127.0.0.1:3001/webhook/json';
const LOOPBACK_ALERT = 'http://127.0.0.1:3003/alert';
const WINDOW_GRACE_MS = 300_000;
const WINDOW_LOOKBACK_MS = 86_400_000;

const NOW = 1_800_000_000_000;
const INTERVAL_MS = 3000;

function storeWith(over: Partial<HealthDeps['store']> = {}): HealthDeps['store'] {
  return {
    getBoothState: () => 'IDLE',
    countQueueJobsByStatus: () => ({ completed: 11 }),
    countNotificationsByStatus: () => ({ delivered: 5 }),
    getOldestInFlightJob: () => undefined,
    countCompletedWithoutNotification: () => 0,
    countCompletedWithoutEventPhoto: () => 0,
    countResolvedPendingPrintsWithoutPhotoUrl: () => 0,
    countCompletedWithUnknownCompletionTime: () => 0,
    countFailedJobs: () => 0,
    countSessionsWithoutProcessingStart: () => 0,
    // PHO-06: no recent resolved print slots, so the upload-streak warning stays quiet in these fixtures.
    getRecentResolvedPrintPhotoFlags: () => [],
    ...over,
  };
}

function cfg(over: Partial<HealthDeps['config']> = {}): HealthDeps['config'] {
  return {
    CMS_IP_WHITELIST: [CMS_IP],
    WEBHOOK_HMAC_SECRET: 'a'.repeat(64),
    NOTIFY_WEBHOOK_URL: LOOPBACK_WEBHOOK,
    ALERT_WEBHOOK_URL: LOOPBACK_ALERT,
    HEALTH_RECONCILE_GRACE_MS: WINDOW_GRACE_MS,
    HEALTH_RECONCILE_LOOKBACK_MS: WINDOW_LOOKBACK_MS,
    PHOTO_STREAK_THRESHOLD: 3,
    ...over,
  };
}

type IngestionStatus = ReturnType<IngestionStatusSource['getStatus']>;

/** A fake poller. Only getStatus() exists, exactly the structural contract. */
function ingestionWith(over: Partial<IngestionStatus> = {}): IngestionStatusSource {
  return {
    getStatus: () => ({
      state: 'running',
      lastSuccessAt: NOW - 3_000,
      consecutiveFailures: 0,
      intervalMs: INTERVAL_MS,
      ...over,
    }),
  };
}

function makeDeps(over: Partial<HealthDeps> = {}): HealthDeps {
  return {
    store: storeWith(),
    agent: { isAgentOnline: () => true },
    config: cfg(),
    nodeEnv: 'production',
    uptimeSeconds: () => 1234.9,
    now: () => NOW,
    ...over,
  };
}

function ingestionWarnings(warnings: string[]): string[] {
  return warnings.filter((w) => /ingestion/i.test(w));
}

describe('OBS-04: the health report and ingestion', () => {
  it('Test 2: warns, and goes degraded, when the last completed poll is older than ten cycles', () => {
    const report = buildHealthReport(
      makeDeps({ ingestion: ingestionWith({ lastSuccessAt: NOW - 31_000 }) }),
    );
    // `status`, not only `warnings`: a push after the return block would fill
    // `warnings` and leave this at 'ok'.
    expect(report.status).toBe('degraded');
    expect(ingestionWarnings(report.warnings)).toHaveLength(1);
  });

  it('Test 3 (control): a fresh poll adds no warning and stays ok', () => {
    const report = buildHealthReport(
      makeDeps({ ingestion: ingestionWith({ lastSuccessAt: NOW - 3_000 }) }),
    );
    expect(report.status).toBe('ok');
    expect(ingestionWarnings(report.warnings)).toEqual([]);
    expect(report.warnings).toEqual([]);
  });

  it('Test 4 (control): no ingestion dependency at all means no warning', () => {
    // The shape of every pre-OBS-04 fixture, and of the four createApp calls in
    // test/ that are not typechecked. Absent is "no information", not a fault.
    const report = buildHealthReport(makeDeps());
    expect(report.status).toBe('ok');
    expect(ingestionWarnings(report.warnings)).toEqual([]);
    expect(report.ingestion).toBeUndefined();
  });
});

describe('OBS-04: through the shipped createApp()', () => {
  let dir: string;
  let store: LocalStore;
  let agentServer: AgentServer;
  let queue: QueueService;

  afterEach(() => {
    queue?.stop();
    agentServer?.stop();
    store?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // The queue is built on THIS file's temporary store, not through
  // createQueueService(). That factory takes no store, so it builds its
  // QueueService on the getStore() singleton. Under vitest.config.ts the
  // singleton points at ./data/test-extension-service.sqlite, a TEST database
  // (src/config.ts only falls back to ./data/extension-service.sqlite when that
  // key is absent), so the production database was never at risk here. The real
  // defect was smaller: createApp received a `store` and a `queue` that named
  // two different databases, and the singleton was never closed.
  //
  // The mtime drift on data/extension-service.sqlite-shm is not from this suite
  // either: it is the OPS-04 backup cron (`*/15`, db:backup). And
  // test/global-teardown.ts matches the `test-` prefix with startsWith on the
  // basename, so the production file can never match it.
  function build(poller: IngestionStatusSource | undefined) {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-ingestion-'));
    store = new LocalStore(path.join(dir, 'test.sqlite'));
    agentServer = new AgentServer({ store });
    queue = new QueueService(store);
    // `poller` is required by ServiceDeps; the cast stands in for the four
    // un-typechecked test/ callers that still omit it.
    return createApp({ config: getConfig(), store, queue, agentServer, poller: poller as IngestionStatusSource });
  }

  // The real clock is in play here (createApp passes no `now`), so "stale" is
  // expressed relative to Date.now().
  const STALE: IngestionStatus = {
    state: 'running',
    lastSuccessAt: Date.now() - 600_000,
    consecutiveFailures: 4,
    intervalMs: INTERVAL_MS,
  };

  it('Test 5: GET /health is 200 and degraded, with one ingestion warning, when the poller is stale', async () => {
    // The only case that can see the createHealthRouter({ ..., ingestion })
    // wiring in app.ts: HealthDeps.ingestion is optional, so tsc cannot catch a
    // dropped line there and every buildHealthReport() case above would stay green.
    const app = build({ getStatus: () => STALE });
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('degraded');
    expect(ingestionWarnings(res.body.warnings)).toHaveLength(1);
  });

  it('wires the booth-fault hold and the event-gate count from the queue and store into /health', async () => {
    // HealthDeps.boothFault / queuedBlockedByEventGate are optional, so tsc cannot
    // catch app.ts forgetting them; only a request through createApp can.
    const app = build({ getStatus: () => ({ ...STALE, lastSuccessAt: Date.now() }) });
    vi.spyOn(queue, 'getBoothFault').mockReturnValue({ reason: 'Incorrect password', since: Date.now() });
    vi.spyOn(store, 'countQueuedJobsBlockedByEventGate').mockReturnValue(2);
    const res = await request(app).get('/health');
    const text = JSON.stringify(res.body.warnings);
    expect(text).toContain('dslrBooth configuration fault');
    expect(text).toContain('2 queued job(s) predate the latest event activation');
  });

  it('Test 6 (control): the body carries no host, user, address or error text', async () => {
    // The fake poller deliberately returns MORE than the contract: if the report
    // were built by spreading getStatus(), these would reach the wire.
    const leaky = {
      getStatus: () => ({
        ...STALE,
        host: 'db.fotoshare.internal',
        user: 'extension_service_ro',
        lastError: "ER_ACCESS_DENIED_ERROR: Access denied for user 'extension_service_ro'@'10.0.0.5'",
      }),
    } as unknown as IngestionStatusSource;
    const app = build(leaky);
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain('@');
    expect(raw).not.toContain('fotoshare');
    expect(raw).not.toContain('extension_service_ro');
    expect(raw).not.toContain('ER_ACCESS_DENIED');
    expect(raw).not.toContain('10.0.0.5');
    // The warning itself is still there: this is silence about WHO, not about WHAT.
    expect(ingestionWarnings(res.body.warnings)).toHaveLength(1);
  });
});

describe('OBS-04: thresholds, grace and state rules', () => {
  const LIMIT_MS = 10 * INTERVAL_MS;

  it('Test 8: one millisecond inside ten cycles is quiet', () => {
    const report = buildHealthReport(
      makeDeps({ ingestion: ingestionWith({ lastSuccessAt: NOW - (LIMIT_MS - 1) }) }),
    );
    expect(report.status).toBe('ok');
    expect(ingestionWarnings(report.warnings)).toEqual([]);
  });

  it('Test 9: one millisecond past ten cycles warns once and goes degraded', () => {
    const report = buildHealthReport(
      makeDeps({ ingestion: ingestionWith({ lastSuccessAt: NOW - (LIMIT_MS + 1) }) }),
    );
    expect(report.status).toBe('degraded');
    expect(ingestionWarnings(report.warnings)).toHaveLength(1);
  });

  it('Test 10: the threshold is read from the seam, not hard-coded in the expression', () => {
    // Same age as Test 8 (quiet at the default of ten cycles).
    const age = LIMIT_MS - 1;
    const quiet = buildHealthReport(makeDeps({ ingestion: ingestionWith({ lastSuccessAt: NOW - age }) }));
    expect(ingestionWarnings(quiet.warnings)).toEqual([]);
    const loud = buildHealthReport(
      makeDeps({ ingestion: ingestionWith({ lastSuccessAt: NOW - age }), ingestionStaleCycles: 1 }),
    );
    expect(loud.status).toBe('degraded');
    expect(ingestionWarnings(loud.warnings)).toHaveLength(1);
  });

  it('Test 11: a poller that has never succeeded is graced by uptime, then reported', () => {
    const fresh = buildHealthReport(
      makeDeps({ ingestion: ingestionWith({ lastSuccessAt: null }), uptimeSeconds: () => 1 }),
    );
    expect(fresh.status).toBe('ok');
    expect(ingestionWarnings(fresh.warnings)).toEqual([]);
    expect(fresh.ingestion?.ageMs).toBeNull();

    const old = buildHealthReport(
      makeDeps({ ingestion: ingestionWith({ lastSuccessAt: null }), uptimeSeconds: () => 600 }),
    );
    expect(old.status).toBe('degraded');
    expect(ingestionWarnings(old.warnings)).toHaveLength(1);
  });

  it('Test 12: unavailable is reported at once, with no start-up grace', () => {
    const report = buildHealthReport(
      makeDeps({
        ingestion: ingestionWith({ state: 'unavailable', lastSuccessAt: null }),
        uptimeSeconds: () => 1,
      }),
    );
    expect(report.status).toBe('degraded');
    expect(ingestionWarnings(report.warnings)).toHaveLength(1);
    expect(report.ingestion?.state).toBe('unavailable');
  });

  it('Test 13: disabled is a warning in production and only reported state elsewhere', () => {
    const disabled = ingestionWith({ state: 'disabled', lastSuccessAt: null });

    const prod = buildHealthReport(makeDeps({ ingestion: disabled, nodeEnv: 'production', uptimeSeconds: () => 1 }));
    expect(prod.status).toBe('degraded');
    expect(ingestionWarnings(prod.warnings)).toHaveLength(1);
    expect(prod.ingestion?.state).toBe('disabled');

    // development carries its own, unrelated "not production" warning, so the
    // assertion is on the ingestion warnings specifically.
    const dev = buildHealthReport(makeDeps({ ingestion: disabled, nodeEnv: 'development', uptimeSeconds: () => 1 }));
    expect(ingestionWarnings(dev.warnings)).toEqual([]);
    expect(dev.ingestion?.state).toBe('disabled');
  });

  it('Test 14: one line, never one per symptom, and it carries the failure count', () => {
    const report = buildHealthReport(
      makeDeps({
        ingestion: ingestionWith({ lastSuccessAt: NOW - 120_000, consecutiveFailures: 7 }),
      }),
    );
    const lines = ingestionWarnings(report.warnings);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('7');
  });

  it('Test 15 (control): no case leaks a host, user, address or error text', () => {
    const leak = (over: Partial<IngestionStatus>): IngestionStatusSource =>
      ({
        getStatus: () => ({
          state: 'running',
          lastSuccessAt: NOW - 120_000,
          consecutiveFailures: 3,
          intervalMs: INTERVAL_MS,
          ...over,
          host: 'db.fotoshare.internal',
          user: 'extension_service_ro',
          lastError: "ER_ACCESS_DENIED_ERROR: Access denied for user 'extension_service_ro'@'10.0.0.5'",
        }),
      }) as unknown as IngestionStatusSource;

    const cases: HealthDeps[] = [
      makeDeps({ ingestion: leak({}) }),
      makeDeps({ ingestion: leak({ state: 'unavailable', lastSuccessAt: null }) }),
      makeDeps({ ingestion: leak({ state: 'disabled', lastSuccessAt: null }), uptimeSeconds: () => 1 }),
      makeDeps({ ingestion: leak({ lastSuccessAt: null }), uptimeSeconds: () => 600 }),
    ];
    for (const deps of cases) {
      const raw = JSON.stringify(buildHealthReport(deps));
      expect(raw).not.toContain('@');
      expect(raw).not.toContain('fotoshare');
      expect(raw).not.toContain('extension_service_ro');
      expect(raw).not.toContain('ER_ACCESS_DENIED');
      expect(raw).not.toContain('10.0.0.5');
    }
  });
});

describe('D4: the hourly source reconciliation on /health', () => {
  it('warns with the count of rows the reconciliation had to recover', () => {
    const report = buildHealthReport(makeDeps({ ingestion: ingestionWith({ reconcileRecovered: 2 }) }));
    expect(report.status).toBe('degraded');
    expect(report.warnings.filter((w) => w.includes('reconciliation recovered'))).toEqual([
      expect.stringContaining('recovered 2 registration(s)'),
    ]);
  });

  it('stays quiet at 0', () => {
    const report = buildHealthReport(makeDeps({ ingestion: ingestionWith({ reconcileRecovered: 0 }) }));
    expect(report.warnings).toEqual([]);
  });
});
