import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { buildHealthReport, type HealthDeps, type IngestionStatusSource } from '../src/ops/healthRoute';
import { createApp } from '../src/app';
import { getConfig } from '../src/config';
import { LocalStore } from '../src/state/localStore';
import { AgentServer } from '../src/agent/agentServer';
import { createQueueService } from '../src/queue/queueService';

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

  afterEach(() => {
    agentServer?.stop();
    store?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function build(poller: IngestionStatusSource | undefined) {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-ingestion-'));
    store = new LocalStore(path.join(dir, 'test.sqlite'));
    agentServer = new AgentServer({ store });
    const queue = createQueueService(agentServer);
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
