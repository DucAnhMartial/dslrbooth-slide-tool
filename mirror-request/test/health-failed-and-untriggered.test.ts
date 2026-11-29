import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import { buildHealthReport, type HealthDeps } from '../src/ops/healthRoute';

// D6 (health half) and D10 (server half), audit 2026-11-29: a guest who ended
// `failed`, and a session that started but never reached processing_start
// (the signature of a dropped dslrBooth trigger), were both silent on /health.

const NOW = 1_800_000_000_000;
const MIN = 60_000;
let store: LocalStore;
let dir: string;

afterEach(() => {
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

function makeStore(): LocalStore {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-health-d6-'));
  store = new LocalStore(path.join(dir, 'test.sqlite'));
  return store;
}

function raw(): { prepare(sql: string): { run(...a: unknown[]): unknown } } {
  return (store as unknown as { db: { prepare(sql: string): { run(...a: unknown[]): unknown } } }).db;
}

function seedJob(id: string, set: string, ...params: unknown[]): void {
  store.ingestRegistration({
    id, name: `Guest ${id}`, email: '', phone: '', mode: 'print',
    registered_at: '2026-09-01 10:00:00.000000', queued_at: NOW - 60 * MIN,
  });
  raw().prepare(`UPDATE queue_job SET ${set} WHERE id = ?`).run(...params, id);
}

function report(): ReturnType<typeof buildHealthReport> {
  const deps: HealthDeps = {
    store,
    agent: { isAgentOnline: () => true },
    config: {
      CMS_IP_WHITELIST: [],
      WEBHOOK_HMAC_SECRET: 'a'.repeat(64),
      NOTIFY_WEBHOOK_URL: 'http://127.0.0.1:3001/webhook/json',
      ALERT_WEBHOOK_URL: 'http://127.0.0.1:3003/alert',
      HEALTH_RECONCILE_GRACE_MS: 5 * MIN,
      HEALTH_RECONCILE_LOOKBACK_MS: 24 * 60 * MIN,
      PHOTO_STREAK_THRESHOLD: 3,
    },
    nodeEnv: 'production',
    now: () => NOW,
  };
  return buildHealthReport(deps);
}

describe('D6: failed jobs inside the reconciliation window', () => {
  it('warns with the count of jobs that ended failed in the last 24 h, and ignores older ones', () => {
    makeStore();
    seedJob('f1', "status = 'failed', dispatched_at = ?", NOW - 30 * MIN);
    seedJob('f2', "status = 'failed', dispatched_at = ?", NOW - 2 * MIN);
    seedJob('old', "status = 'failed', dispatched_at = ?", NOW - 48 * 60 * MIN);
    const r = report();
    expect(r.status).toBe('degraded');
    expect(r.warnings.filter((w) => w.includes('ended failed'))).toEqual([expect.stringMatching(/^2 job\(s\)/)]);
  });

  it('is quiet with no failed job', () => {
    makeStore();
    seedJob('ok', "status = 'completed', completed_at = ?", NOW - 30 * MIN);
    expect(report().warnings.filter((w) => w.includes('ended failed'))).toEqual([]);
  });
});

describe('D10: session_start with no processing_start after 10 minutes', () => {
  it('warns for a session started 15 minutes ago with no print slot, not for one with a slot or one still young', () => {
    makeStore();
    seedJob('lost', "status = 'failed', session_started_at = ?", NOW - 15 * MIN);
    seedJob('young', "status = 'in_progress', session_started_at = ?", NOW - 5 * MIN);
    seedJob('shot', "status = 'completed', session_started_at = ?, completed_at = ?", NOW - 15 * MIN, NOW - 14 * MIN);
    store.openOrOverwritePendingPrint({ jobId: 'shot', compositePath: 'C:\\Prints\\a.jpg', attemptNo: 1, openedAt: NOW - 14 * MIN, expiresAt: NOW });
    const lines = report().warnings.filter((w) => w.includes('no processing_start'));
    expect(lines).toEqual([expect.stringMatching(/^1 session\(s\)/)]);
  });
});
