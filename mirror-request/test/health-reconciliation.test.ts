import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import { buildHealthReport, type HealthDeps, type HealthReport } from '../src/ops/healthRoute';
import { installLoopbackOnlyFetch, type LoopbackOnlyFetch } from './helpers/loopbackOnlyFetch';

// ---------------------------------------------------------------------------
// OBS-01 / OBS-02 (Phase 17-04): /health reconciles what `completed` claims
// against what the other tables hold. This file puts a REAL LocalStore (temp
// file; the production database is never opened) under buildHealthReport() and
// states the property ROADMAP criterion 4 asks for in the only form it can be
// stated: WITHIN A GIVEN WINDOW, the number /health reports equals the number a
// direct SQL count returns on that same window — no row inside the window is
// skipped. Rows outside the window are outside on purpose (D-06), and test 4
// shows what that buys.
//
// The seed has the shape measured on production on 2026-10-05 (audit H9):
// 42 `completed` jobs, 22 with an event_photo, 9 with a notification_record
// (so 33 without a notification and 20 without a photo), plus 49 pending_print
// rows of which 12 are resolved with photo_url NULL (the signature of C4': an
// upload that arrived late and was attributed to the wrong customer; one of
// those 12 carries approved_by = 'printing'). Only the numerators 33 / 20 / 12
// are claimed; which of the other 37 print rows were in which state on
// production is not something this file asserts.
//
// No network is used. installLoopbackOnlyFetch() is installed in beforeAll all
// the same (a phase-wide rule: a later edit that makes one of these tests call
// out must be refused, not silently allowed) and the last test requires that it
// refused nothing.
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

type RawDb = {
  prepare(sql: string): { run(...a: unknown[]): unknown; get(...a: unknown[]): unknown; all(...a: unknown[]): unknown[] };
};

function rawDb(store: LocalStore): RawDb {
  return (store as unknown as { db: RawDb }).db;
}

function makeStore(): LocalStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-p17-health-'));
  const store = new LocalStore(path.join(dir, 'test.sqlite'));
  cleanups.push(() => {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return store;
}

const DAY = 86_400_000;
const GRACE = 300_000;
const DEFAULT_LOOKBACK = DAY;
// First and last `completed_at` of the 42 production jobs (2026-08-06 and
// 2026-08-21), measured 2026-10-05 on a db:backup copy.
const FIRST_COMPLETED = 1_786_031_126_865;
const LAST_COMPLETED = 1_787_311_077_626;

/**
 * A real registration + queue_job through the real store, then moved to the
 * state under test. The queue_job.status / completed_at write is raw SQL
 * because no store method lets a test choose completed_at, and a `completed`
 * row with a chosen time is exactly what production holds (the 42 jobs).
 */
function seedJob(
  store: LocalStore,
  jobId: string,
  opts: { completedAt: number | null; notification?: boolean; eventPhoto?: boolean },
): void {
  store.ingestRegistration({
    id: jobId,
    name: `Guest ${jobId}`,
    email: `${jobId}@example.invalid`,
    phone: '',
    mode: 'print',
    registered_at: '2026-08-06 10:00:00.000000',
    received_at: 1_000,
    queued_at: 1_000,
  });
  rawDb(store)
    .prepare("UPDATE queue_job SET status = 'completed', completed_at = ? WHERE id = ?")
    .run(opts.completedAt, jobId);
  if (opts.notification) {
    store.enqueueNotification({ jobId, photoUrl: `https://cdn.example.invalid/${jobId}.jpg`, dueAt: 1_000 });
  }
  if (opts.eventPhoto) {
    store.recordEventPhoto({
      jobId,
      eventId: 'evt-test',
      guestName: `Guest ${jobId}`,
      photoUrl: `https://cdn.example.invalid/${jobId}.jpg`,
      capturedAt: opts.completedAt ?? 1_000,
    });
  }
}

/**
 * A pending_print slot driven to 'resolved' by the real writers. `photo_url`
 * stays NULL unless asked for, which is the C4' signature measured on
 * production as 12 of 49 rows.
 */
function seedResolvedPrint(
  store: LocalStore,
  jobId: string,
  resolvedAt: number,
  withPhotoUrl: boolean,
  approvedBy: 'printing' | 'grace' | 'operator' = 'grace',
): void {
  store.openOrOverwritePendingPrint({ attemptNo: 1, jobId, compositePath: `C:\\x\\${jobId}.png`, openedAt: resolvedAt - 10, expiresAt: resolvedAt + 1_000 });
  expect(store.markPendingPrintFinalized(jobId, approvedBy, resolvedAt).matched).toBe(true);
  if (withPhotoUrl) {
    expect(store.setPendingPrintPhotoUrl(jobId, `https://cdn.example.invalid/${jobId}.jpg`)).toBe(true);
  }
}

/** 42 completed / 22 with event_photo / 9 with notification; 49 prints of which 12 lack photo_url. */
function seedProductionShape(store: LocalStore): void {
  const step = (LAST_COMPLETED - FIRST_COMPLETED) / 41;
  for (let i = 0; i < 42; i += 1) {
    seedJob(store, `job-${i}`, {
      completedAt: i === 41 ? LAST_COMPLETED : Math.round(FIRST_COMPLETED + i * step),
      // i % 5 === 0 for i in 0..41 is 0,5,...,40 = 9 jobs: 42 - 9 = 33 without.
      notification: i % 5 === 0,
      // even i in 0..41 is 21 jobs, plus job 41 = 22 with a photo: 42 - 22 = 20 without.
      eventPhoto: i % 2 === 0 || i === 41,
    });
  }
  for (let i = 0; i < 49; i += 1) {
    const resolvedAt = Math.round(FIRST_COMPLETED + (i * (LAST_COMPLETED - FIRST_COMPLETED)) / 48);
    // The first 12 are the unattributed ones (photo_url NULL); the single
    // approved_by = 'printing' row among them is the one measured on production.
    seedResolvedPrint(store, `pp-${i}`, resolvedAt, i >= 12, i === 0 ? 'printing' : 'grace');
  }
}

function depsFor(
  store: LocalStore,
  now: number,
  cfgOver: Partial<HealthDeps['config']> = {},
): HealthDeps {
  return {
    store,
    agent: { isAgentOnline: () => true },
    config: {
      CMS_IP_WHITELIST: [],
      WEBHOOK_HMAC_SECRET: 'a'.repeat(64),
      // Non-empty on purpose: the two webhook warnings (OBS-03, NOT-05) are
      // not what this file counts, and an empty key would add a line to every
      // report below.
      NOTIFY_WEBHOOK_URL: 'http://127.0.0.1:3001/webhook/json',
      ALERT_WEBHOOK_URL: 'http://127.0.0.1:3003/alert',
      HEALTH_RECONCILE_GRACE_MS: GRACE,
      HEALTH_RECONCILE_LOOKBACK_MS: DEFAULT_LOOKBACK,
      PHOTO_STREAK_THRESHOLD: 3,
      ...cfgOver,
    },
    nodeEnv: 'production',
    uptimeSeconds: () => 1,
    now: () => now,
  };
}

const LINES = {
  notification: /^(\d+) completed job\(s\) have no notification record/,
  eventPhoto: /^(\d+) completed job\(s\) have no event photo recorded/,
  print: /^(\d+) print slot\(s\) were resolved with no photo link/,
  completionTime: /^(\d+) completed job\(s\) have no completion time/,
};

/** The four numbers /health reports; an absent warning is a 0. */
function reported(report: HealthReport): [number, number, number, number] {
  const pick = (re: RegExp): number => {
    const hits = report.warnings.map((w) => re.exec(w)).filter((m): m is RegExpExecArray => m !== null);
    expect(hits.length).toBeLessThanOrEqual(1);
    return hits.length === 0 ? 0 : Number(hits[0][1]);
  };
  return [pick(LINES.notification), pick(LINES.eventPhoto), pick(LINES.print), pick(LINES.completionTime)];
}

function reconciliationWarnings(report: HealthReport): string[] {
  return report.warnings.filter((w) => Object.values(LINES).some((re) => re.test(w)));
}

/**
 * The counts, written independently of the store's own queries (LEFT JOIN
 * against the child tables rather than NOT EXISTS) so this is a second opinion,
 * not a method compared with itself. notification_record.jobId, event_photo.jobId
 * and pending_print.jobId are all PRIMARY KEY, so the joins cannot duplicate a row.
 */
function directCounts(store: LocalStore, from: number, to: number): [number, number, number] {
  const db = rawDb(store);
  const n = db
    .prepare(
      `SELECT COUNT(*) AS n FROM queue_job j LEFT JOIN notification_record nr ON nr.jobId = j.id
       WHERE j.status = 'completed' AND j.completed_at BETWEEN ? AND ? AND nr.jobId IS NULL`,
    )
    .get(from, to) as { n: number };
  const p = db
    .prepare(
      `SELECT COUNT(*) AS n FROM queue_job j LEFT JOIN event_photo ep ON ep.jobId = j.id
       WHERE j.status = 'completed' AND j.completed_at BETWEEN ? AND ? AND ep.jobId IS NULL`,
    )
    .get(from, to) as { n: number };
  const r = db
    .prepare(
      `SELECT COUNT(*) AS n FROM pending_print
       WHERE status = 'resolved' AND photo_url IS NULL AND resolved_at BETWEEN ? AND ?`,
    )
    .get(from, to) as { n: number };
  return [n.n, p.n, r.n];
}

describe('OBS-01/OBS-02 — /health against a real store', () => {
  it('test 1: a window covering 2026-08 reports 33 / 20 / 12 / 0 and status degraded (production shape)', () => {
    const store = makeStore();
    seedProductionShape(store);
    // Direct sanity of the seed itself, so a wrong seed cannot make the rest vacuous.
    const raw = rawDb(store);
    expect((raw.prepare("SELECT COUNT(*) AS n FROM queue_job WHERE status = 'completed'").get() as { n: number }).n).toBe(42);
    expect((raw.prepare('SELECT COUNT(*) AS n FROM event_photo').get() as { n: number }).n).toBe(22);
    expect((raw.prepare('SELECT COUNT(*) AS n FROM notification_record').get() as { n: number }).n).toBe(9);
    expect((raw.prepare('SELECT COUNT(*) AS n FROM pending_print').get() as { n: number }).n).toBe(49);
    expect(
      (raw.prepare("SELECT COUNT(*) AS n FROM pending_print WHERE approved_by = 'printing'").get() as { n: number }).n,
    ).toBe(1);

    const now = LAST_COMPLETED + GRACE + 1_000;
    // Computed, not typed in: from the oldest completed_at to `now`, plus a day of margin.
    const lookback = now - FIRST_COMPLETED + DAY;
    const report = buildHealthReport(depsFor(store, now, { HEALTH_RECONCILE_LOOKBACK_MS: lookback }));

    expect(reported(report)).toEqual([33, 20, 12, 0]);
    expect(report.status).toBe('degraded');
    expect(reconciliationWarnings(report)).toHaveLength(3);
  });

  it('test 2: for any window, the number /health reports EQUALS an independent SQL count on that window — no row inside it is skipped', () => {
    const store = makeStore();
    seedProductionShape(store);
    const mid = Math.round((FIRST_COMPLETED + LAST_COMPLETED) / 2);
    // [from, to] pairs. `now` and `lookback` are derived so that
    // now - lookback === from and now - grace === to exactly.
    const windows: Array<[number, number]> = [
      [FIRST_COMPLETED - DAY, LAST_COMPLETED + DAY], // everything
      [FIRST_COMPLETED - DAY, mid], // first half
      [mid + 1, LAST_COMPLETED + DAY], // second half
      // A one-millisecond window, inclusive on both edges. Width 0 (from === to)
      // is deliberately NOT here: lookback === grace is the disabled-window case
      // (test 6), so /health reads it as a misconfiguration rather than as a
      // single instant, whatever the store would count for it.
      [FIRST_COMPLETED, FIRST_COMPLETED + 1],
      [LAST_COMPLETED, LAST_COMPLETED + 1],
      [FIRST_COMPLETED + 3 * DAY, FIRST_COMPLETED + 9 * DAY], // an interior slice
    ];
    const seen = new Set<string>();
    for (const [from, to] of windows) {
      const now = to + GRACE;
      const lookback = now - from;
      const report = buildHealthReport(depsFor(store, now, { HEALTH_RECONCILE_LOOKBACK_MS: lookback }));
      const [n, p, r] = reported(report).slice(0, 3);
      const direct = directCounts(store, from, to);
      expect([n, p, r]).toEqual(direct);
      seen.add(direct.join('/'));
    }
    // The comparison is only worth something if the windows give different
    // answers: otherwise "equal" could be two zeros agreeing.
    expect(seen.size).toBeGreaterThanOrEqual(4);
    expect(seen.has('33/20/12')).toBe(true);
  });

  it('test 3 (upper bound): a job completed at `now` with no photo and no notification raises nothing', () => {
    const store = makeStore();
    const now = LAST_COMPLETED + 30 * DAY;
    seedJob(store, 'job-fresh', { completedAt: now });
    seedResolvedPrint(store, 'pp-fresh', now, false);

    const report = buildHealthReport(depsFor(store, now));
    expect(reported(report)).toEqual([0, 0, 0, 0]);
    expect(report.status).toBe('ok');
    // ...and it WOULD be reported with no grace, which is what the bound buys:
    // the customer still at the booth does not raise an alarm.
    const noGrace = buildHealthReport(depsFor(store, now, { HEALTH_RECONCILE_GRACE_MS: 0 }));
    expect(reported(noGrace).slice(0, 3)).toEqual([1, 1, 1]);
  });

  it('test 4 (lower bound, D-06): the same data under the real clock and the 24 h default reports 0 / 0 / 0 / 0 and no reconciliation warning', () => {
    const store = makeStore();
    seedProductionShape(store);
    const now = Date.now();
    // The test is only meaningful if the seeded history is older than the
    // lookback. A clock that has not reached the seed would make this a false
    // pass, so say so loudly instead.
    expect(now).toBeGreaterThan(LAST_COMPLETED + 2 * DAY);

    const report = buildHealthReport(depsFor(store, now));
    expect(reported(report)).toEqual([0, 0, 0, 0]);
    expect(reconciliationWarnings(report)).toEqual([]);
    expect(report.status).toBe('ok');
    // Same store, same code, wider lookback: the 33 / 20 / 12 are all still there.
    const wide = buildHealthReport(depsFor(store, now, { HEALTH_RECONCILE_LOOKBACK_MS: now - FIRST_COMPLETED + DAY }));
    expect(reported(wide)).toEqual([33, 20, 12, 0]);
  });

  it('test 5 (exact edges): now - grace and now - lookback are inside the window, one millisecond further out is not', () => {
    const now = LAST_COMPLETED + 30 * DAY;
    const cases: Array<[string, number, number]> = [
      ['now - grace', now - GRACE, 1],
      ['now - grace + 1', now - GRACE + 1, 0],
      ['now - lookback', now - DEFAULT_LOOKBACK, 1],
      ['now - lookback - 1', now - DEFAULT_LOOKBACK - 1, 0],
    ];
    for (const [label, at, expected] of cases) {
      const store = makeStore();
      seedJob(store, 'job-edge', { completedAt: at });
      seedResolvedPrint(store, 'pp-edge', at, false);
      const report = buildHealthReport(depsFor(store, now));
      // One job and one print at the same instant: all three windowed reads
      // must agree about which side of the edge it is on.
      expect({ label, got: reported(report).slice(0, 3) }).toEqual({ label, got: [expected, expected, expected] });
    }
  });

  it('test 6 (fail-closed): lookback <= grace raises the disabled-window warning and status degraded, though every count is 0', () => {
    const store = makeStore();
    seedProductionShape(store);
    const now = Date.now();
    for (const lookback of [GRACE, GRACE - 1, 0]) {
      const report = buildHealthReport(depsFor(store, now, { HEALTH_RECONCILE_LOOKBACK_MS: lookback }));
      expect(reported(report)).toEqual([0, 0, 0, 0]);
      expect(report.status).toBe('degraded');
      expect(report.warnings.filter((w) => /HEALTH_RECONCILE_LOOKBACK_MS/.test(w))).toHaveLength(1);
    }
  });

  it('test 7: a completed job with no completed_at is reported by the fourth count even though no window can see it', () => {
    const store = makeStore();
    const now = Date.now();
    seedJob(store, 'job-notime', { completedAt: null });
    // A window as wide as the clock allows still misses it...
    const wide = buildHealthReport(depsFor(store, now, { HEALTH_RECONCILE_LOOKBACK_MS: now }));
    // ...which is exactly why the fourth read exists and has no window.
    expect(reported(wide)).toEqual([0, 0, 0, 1]);
    expect(wide.status).toBe('degraded');
  });

  it('test 8: nothing in this file reached a non-loopback host', () => {
    expect(gate.blockedCount).toBe(0);
    expect(gate.blockedHosts).toEqual([]);
  });
});
