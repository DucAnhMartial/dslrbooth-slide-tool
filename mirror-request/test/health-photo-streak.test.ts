import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import {
  buildHealthReport,
  PHOTO_STREAK_WARNING_PREFIX,
  type HealthDeps,
  type HealthReport,
} from '../src/ops/healthRoute';
import { installLoopbackOnlyFetch, type LoopbackOnlyFetch } from './helpers/loopbackOnlyFetch';

// ---------------------------------------------------------------------------
// PHO-06 (audit H10, ROADMAP SC5): "captured, but the upload never came back".
//
// THE MEASUREMENT TRAP THIS FILE IS BUILT AROUND. The OBS-02 warning in
// healthRoute.ts (Phase 17) already fires on the SAME data as PHO-06 — any
// resolved print slot with photo_url NULL — from the FIRST job. So at the level
// of /health `warnings.length` or `status`, "two jobs" is already degraded and
// already has a warning, because of OBS-02, not PHO-06. An assertion written
// against `warnings.length` / `status` would be green for the wrong reason and
// would stay green after the PHO-06 signal was deleted outright.
//
// Therefore EVERY assertion about PHO-06 below matches on its own constant
// prefix (PHOTO_STREAK_WARNING_PREFIX) and counts only those entries. The single
// test that looks at `status` (test 6) looks at it in the direction the trap does
// not cover: a PHO-06 warning present => status degraded.
//
// A real LocalStore (temp file; the production database is never opened) is used
// so the SQL predicate runs for real. installLoopbackOnlyFetch() is installed for
// the phase-wide reason (a later edit that makes these tests call out must be
// refused), and nothing here uses the network.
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-p15-streak-'));
  const store = new LocalStore(path.join(dir, 'test.sqlite'));
  cleanups.push(() => {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return store;
}

const DAY = 86_400_000;
const GRACE = 300_000;
// Round, but not a multiple of anything the windows use, so an off-by-one at a
// bound would show.
const NOW = 1_800_000_123_456;

/** resolved_at for the i-th job, newest = 0. All inside [NOW - DAY, NOW - GRACE]. */
function at(i: number): number {
  return NOW - GRACE - 60_000 - i * 1_000;
}

/**
 * A pending_print slot driven to 'resolved' by the REAL writers, with a
 * composite (the booth finished capturing) and, optionally, a photo link.
 */
function seedPrint(store: LocalStore, jobId: string, resolvedAt: number, withPhotoUrl: boolean): void {
  store.openPendingPrint({
    jobId,
    compositePath: `C:\\booth\\${jobId}.png`,
    openedAt: resolvedAt - 10,
    expiresAt: resolvedAt + 1_000,
  });
  expect(store.markPendingPrintFinalized(jobId, 'grace', resolvedAt).matched).toBe(true);
  if (withPhotoUrl) {
    expect(store.setPendingPrintPhotoUrl(jobId, `https://cdn.example.invalid/${jobId}.jpg`)).toBe(true);
  }
}

/**
 * A resolved slot that NEVER had a composite: markPendingPrintFinalized inserts
 * it when no slot was opened (localStore.ts, the "no row" branch). This is
 * "never had a slot", not "captured, upload not back".
 */
function seedNeverHadSlot(store: LocalStore, jobId: string, resolvedAt: number): void {
  expect(store.markPendingPrintFinalized(jobId, 'grace', resolvedAt).matched).toBe(true);
}

function depsFor(store: LocalStore, cfgOver: Partial<HealthDeps['config']> = {}): HealthDeps {
  return {
    store,
    agent: { isAgentOnline: () => true },
    config: {
      CMS_IP_WHITELIST: [],
      WEBHOOK_HMAC_SECRET: 'a'.repeat(64),
      // Non-empty so the two webhook warnings are not in every report.
      NOTIFY_WEBHOOK_URL: 'http://127.0.0.1:3001/webhook/json',
      ALERT_WEBHOOK_URL: 'http://127.0.0.1:3003/alert',
      HEALTH_RECONCILE_GRACE_MS: GRACE,
      HEALTH_RECONCILE_LOOKBACK_MS: DAY,
      PHOTO_STREAK_THRESHOLD: 3,
      ...cfgOver,
    },
    nodeEnv: 'production',
    uptimeSeconds: () => 1,
    now: () => NOW,
  };
}

/** The ONLY way this file recognises the PHO-06 warning. */
function streakWarnings(report: HealthReport): string[] {
  return report.warnings.filter((w) => w.startsWith(PHOTO_STREAK_WARNING_PREFIX));
}

/** The OBS-02 line, matched by its own distinct text. */
function obs02Warnings(report: HealthReport): string[] {
  return report.warnings.filter((w) => /print slot\(s\) were resolved with no photo link/.test(w));
}

describe('PHO-06 — N consecutive captured-but-no-photo-link jobs raise exactly one warning', () => {
  it('test 1: three consecutive resolved slots with a composite and no photo_url give EXACTLY ONE PHO-06 warning', () => {
    const store = makeStore();
    seedPrint(store, 'job-a', at(0), false);
    seedPrint(store, 'job-b', at(1), false);
    seedPrint(store, 'job-c', at(2), false);

    const report = buildHealthReport(depsFor(store));

    expect(streakWarnings(report)).toHaveLength(1);
  });

  it('test 2: two such slots give NO PHO-06 warning', () => {
    const store = makeStore();
    seedPrint(store, 'job-a', at(0), false);
    seedPrint(store, 'job-b', at(1), false);

    const report = buildHealthReport(depsFor(store));

    // Deliberately NOT asserting anything about report.warnings.length or
    // report.status: with two jobs OBS-02 has already fired and the report is
    // already degraded, so either would be true for a reason that is not PHO-06.
    expect(streakWarnings(report)).toEqual([]);
  });

  it('test 3: with three slots OBS-02 and PHO-06 are two separate entries (kept apart on purpose — Open Question 5)', () => {
    const store = makeStore();
    seedPrint(store, 'job-a', at(0), false);
    seedPrint(store, 'job-b', at(1), false);
    seedPrint(store, 'job-c', at(2), false);

    const report = buildHealthReport(depsFor(store));

    expect(obs02Warnings(report)).toHaveLength(1);
    expect(streakWarnings(report)).toHaveLength(1);
    expect(obs02Warnings(report)[0]).not.toBe(streakWarnings(report)[0]);
  });

  it('test 4a: a slot that never had a composite is not counted — three rows of which one has no composite leave only two', () => {
    const store = makeStore();
    seedPrint(store, 'job-a', at(0), false);
    seedNeverHadSlot(store, 'job-b', at(1));
    seedPrint(store, 'job-c', at(2), false);

    const report = buildHealthReport(depsFor(store));

    expect(streakWarnings(report)).toEqual([]);
  });

  it('test 4b: a slot with no composite is not a BREAK in the streak either — it is simply not a row', () => {
    const store = makeStore();
    seedPrint(store, 'job-a', at(0), false);
    seedNeverHadSlot(store, 'job-b', at(1));
    seedPrint(store, 'job-c', at(2), false);
    seedPrint(store, 'job-d', at(3), false);

    const report = buildHealthReport(depsFor(store));

    expect(streakWarnings(report)).toHaveLength(1);
  });

  it('test 5: one slot WITH a photo link among the three most recent breaks the streak', () => {
    const store = makeStore();
    seedPrint(store, 'job-a', at(0), false);
    seedPrint(store, 'job-b', at(1), true);
    seedPrint(store, 'job-c', at(2), false);

    const report = buildHealthReport(depsFor(store));

    expect(streakWarnings(report)).toEqual([]);
  });

  it('test 6: a PHO-06 warning moves status to degraded (it is pushed BEFORE status is computed)', () => {
    const store = makeStore();
    seedPrint(store, 'job-a', at(0), false);
    seedPrint(store, 'job-b', at(1), false);
    seedPrint(store, 'job-c', at(2), false);

    const report = buildHealthReport(depsFor(store));

    // The one place this file looks at status — and in the direction the OBS-02
    // trap does not cover: it proves the warning is part of the list status is
    // derived from, not appended after it.
    expect(streakWarnings(report)).toHaveLength(1);
    expect(report.status).toBe('degraded');
  });
});
