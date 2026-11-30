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
import { BoothRuntime, defaultBoothQueue } from '../src/booth/boothRuntime';

// Multi-event §5.6: /health reports each booth, warns (degraded) on an open
// event whose booth is offline, faulted or missing, and only NOTES (not
// degraded) tickets of an ets_web event no CMS event is linked to.

const NOW = 1_800_000_000_000;

function makeDeps(over: Partial<HealthDeps> = {}): HealthDeps {
  return {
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
    uptimeSeconds: () => 100,
    now: () => NOW,
    ...over,
  };
}

const boothA = { boothId: 'b-a', name: 'Booth A', eventId: 'ev-a', agentOnline: true, boothState: 'IDLE', queued: 2 };
const openA = [{ id: 'ev-a', name: 'Gala A' }];

describe('health per booth (buildHealthReport)', () => {
  it('the report lists every booth', () => {
    const b = { boothId: 'b-b', name: 'Booth B', eventId: null, agentOnline: false, boothState: 'IDLE', queued: 0 };
    const report = buildHealthReport(makeDeps({ booths: () => [boothA, b], openEvents: () => openA }));
    expect(report.booths).toEqual([boothA, b]);
    // An unattached offline booth is not a fault.
    expect(report.status).toBe('ok');
  });

  it('warns when the booth of an open event is offline', () => {
    const report = buildHealthReport(makeDeps({
      booths: () => [{ ...boothA, agentOnline: false }], openEvents: () => openA,
    }));
    expect(report.status).toBe('degraded');
    expect(report.warnings).toEqual([expect.stringMatching(/^Booth "Booth A" .*open event "Gala A".*offline/)]);
  });

  it('is quiet about an offline booth whose event is closed', () => {
    const report = buildHealthReport(makeDeps({ booths: () => [{ ...boothA, agentOnline: false }], openEvents: () => [] }));
    expect(report.warnings).toEqual([]);
  });

  it('warns, naming the booth, when a booth is held on a configuration fault', () => {
    const report = buildHealthReport(makeDeps({
      booths: () => [{ ...boothA, fault: 'wrong Local API password' }], openEvents: () => openA,
    }));
    expect(report.status).toBe('degraded');
    expect(report.warnings).toEqual([expect.stringContaining('dslrBooth configuration fault')]);
    expect(report.warnings[0]).toContain('Booth "Booth A"');
  });

  it('warns about an open event with no booth', () => {
    const report = buildHealthReport(makeDeps({ booths: () => [], openEvents: () => openA }));
    expect(report.status).toBe('degraded');
    expect(report.warnings).toEqual([expect.stringMatching(/^Event "Gala A" is open but has no booth/)]);
  });

  it('notes, without going degraded, tickets of an ets event no CMS event is linked to', () => {
    const report = buildHealthReport(makeDeps({
      unlinkedEtsEvents: () => [{ etsEventCode: 'EVT9', tickets24h: 7 }, { etsEventCode: null, tickets24h: 2 }],
    }));
    expect(report.status).toBe('ok');
    expect(report.warnings).toEqual([]);
    expect(report.notices).toEqual([
      expect.stringMatching(/^7 ticket\(s\) checked in over the last 24 h for ets event EVT9 are not linked/),
      expect.stringMatching(/^2 ticket\(s\) checked in over the last 24 h with no ets event code/),
    ]);
  });

  it('says the VIEW needs 07-registrations-event.sql when the poller fails on missing columns', () => {
    const ingestion: IngestionStatusSource = {
      getStatus: () => ({
        state: 'running', lastSuccessAt: null, consecutiveFailures: 40, intervalMs: 3000, viewMissingColumns: true,
      }),
    };
    const report = buildHealthReport(makeDeps({ ingestion }));
    expect(report.status).toBe('degraded');
    expect(report.warnings).toEqual([expect.stringContaining('07-registrations-event.sql')]);
  });
});

describe('health per booth (through createApp)', () => {
  let dir: string;
  let store: LocalStore;
  let agentServer: AgentServer;
  let runtime: BoothRuntime;

  afterEach(() => {
    runtime?.stop();
    agentServer?.stop();
    store?.close();
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function build() {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-multi-booth-'));
    store = new LocalStore(path.join(dir, 'test.sqlite'));
    agentServer = new AgentServer({ store });
    runtime = new BoothRuntime({ store, agentServer });
    const poller = { getStatus: () => ({ state: 'running' as const, lastSuccessAt: Date.now(), consecutiveFailures: 0, intervalMs: 3000 }) };
    return createApp({ config: getConfig(), store, runtime, queue: defaultBoothQueue(runtime), agentServer, poller });
  }

  it('reports each booth, its offline warning, its fault without the raw reason, and unlinked tickets', async () => {
    const app = build();
    const ev = store.createEvent({ name: 'Gala A' });
    store.linkEventToEts(ev.id, 'EVT1');
    store.openEvent(ev.id, Date.now() - 1000);
    const { id: boothId } = store.createBooth('Booth A');
    store.attachBooth(boothId, ev.id);
    runtime.refresh();
    const entry = runtime.all().find((e) => e.boothId === boothId)!;
    vi.spyOn(entry.queue, 'getBoothFault').mockReturnValue({
      reason: 'error sending request for url (http://localhost:1500/api/start?password=SECRET-PW): Incorrect password',
      since: Date.now(),
    });
    const reg = { name: 'X', email: 'x@example.com', phone: '0900000000', mode: 'print', registered_at: '2026-11-30 10:00:00', queued_at: Date.now() };
    store.ingestRegistration({ ...reg, id: 'r-1', ets_event_code: 'EVT-OTHER' }, { etsEventCode: 'EVT-OTHER' });
    store.ingestRegistration({ ...reg, id: 'r-2', ets_event_code: 'EVT1' }, { etsEventCode: 'EVT1' });

    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    const booth = res.body.booths.find((b: { boothId: string }) => b.boothId === boothId);
    expect(booth).toMatchObject({ name: 'Booth A', eventId: ev.id, agentOnline: false, boothState: 'IDLE', queued: 1 });
    expect(booth.fault).toBe('wrong Local API password');
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('SECRET-PW');
    expect(res.body.warnings).toEqual(expect.arrayContaining([
      expect.stringMatching(/^Booth "Booth A" .*offline/),
      expect.stringContaining('dslrBooth configuration fault'),
    ]));
    expect(res.body.notices).toEqual([expect.stringMatching(/^1 ticket\(s\) .* ets event EVT-OTHER /)]);
  });
});
