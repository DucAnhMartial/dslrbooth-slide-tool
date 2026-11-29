import { describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { buildHealthReport, createHealthRouter, type HealthDeps } from '../src/ops/healthRoute';

// ---------------------------------------------------------------------------
// GET /health.
//
// The endpoint exists because of a specific failure mode, and that failure
// mode — not uptime — is what these cases pin. Three real defects were live on
// the production host simultaneously and NONE of them was visible anywhere
// except a rotating log file: the process running outside production mode with
// its own fail-fast therefore inert, six notifications dead after exhausting
// retries, and webhook signature verification silently off. The room screen
// looked perfect the whole time.
//
// So the assertions below are mostly about `warnings`: each condition that was
// silent must now produce a line an operator can read. A test that only
// checked `status === 'ok'` on a healthy service would have passed against the
// broken host too.
// ---------------------------------------------------------------------------

const CMS_IP = '192.168.12.40';
const OUTSIDE_IP = '119.17.222.65';
// Loopback on purpose (Phase 17 D-01): nothing in this suite may name a host
// that could receive a real photo link.
const LOOPBACK_WEBHOOK = 'http://127.0.0.1:3001/webhook/json';
const LOOPBACK_ALERT = 'http://127.0.0.1:3003/alert';

// Phase 17-04: HealthDeps.store gained four reconciliation reads and
// HealthDeps.config three keys. Every fixture goes through these two builders
// so a test that only cares about one field still hands buildHealthReport() a
// complete dependency object (a missing method is a TypeError at runtime — the
// suite does not typecheck test/).
const WINDOW_GRACE_MS = 300_000;
const WINDOW_LOOKBACK_MS = 86_400_000;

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
    // A loopback URL, not '': since OBS-03 an empty NOTIFY_WEBHOOK_URL is a
    // warning, so a default of '' would make "nothing is wrong" untrue by
    // construction. Tests that want the empty case say so explicitly. The same
    // goes for ALERT_WEBHOOK_URL since 17-04 (NOT-05, operational half).
    NOTIFY_WEBHOOK_URL: LOOPBACK_WEBHOOK,
    ALERT_WEBHOOK_URL: LOOPBACK_ALERT,
    HEALTH_RECONCILE_GRACE_MS: WINDOW_GRACE_MS,
    HEALTH_RECONCILE_LOOKBACK_MS: WINDOW_LOOKBACK_MS,
    PHOTO_STREAK_THRESHOLD: 3,
    ...over,
  };
}

function makeDeps(over: Partial<HealthDeps> = {}): HealthDeps {
  return {
    store: storeWith(),
    agent: { isAgentOnline: () => true },
    config: cfg(),
    nodeEnv: 'production',
    uptimeSeconds: () => 1234.9,
    ...over,
  };
}

function withFakeIp(app: express.Express, ip: string): express.Express {
  app.use((req, _res, next) => {
    Object.defineProperty(req, 'ip', { value: ip, configurable: true });
    next();
  });
  return app;
}

function appFor(deps: HealthDeps, ip: string): express.Express {
  const app = withFakeIp(express(), ip);
  app.use(createHealthRouter(deps));
  return app;
}

describe('the health report', () => {
  it('is quiet when nothing is wrong', () => {
    const report = buildHealthReport(makeDeps());
    expect(report.status).toBe('ok');
    expect(report.warnings).toEqual([]);
    expect(report.mode).toBe('production');
    expect(report.webhookAuth).toBe('enforced');
    expect(report.uptimeSeconds).toBe(1234);
  });

  it('names the consequence when the service is not in production mode', () => {
    // The exact condition found live: NODE_ENV=staging on the production host.
    const report = buildHealthReport(makeDeps({ nodeEnv: 'staging' }));
    expect(report.status).toBe('degraded');
    expect(report.warnings.join(' ')).toContain('staging');
    expect(report.warnings.join(' ')).toMatch(/signature verification/i);
  });

  it('reports permanently failed notifications at any count above zero', () => {
    const report = buildHealthReport(
      makeDeps({
        store: storeWith({
          getBoothState: () => 'IDLE',
          countQueueJobsByStatus: () => ({}),
          countNotificationsByStatus: () => ({ delivered: 5, failed: 6 }),
          getOldestInFlightJob: () => undefined,
        }),
      }),
    );
    expect(report.status).toBe('degraded');
    expect(report.warnings.join(' ')).toContain('6 photo notification(s)');
    // No threshold: one is reported exactly as six is.
    const one = buildHealthReport(
      makeDeps({
        store: storeWith({
          getBoothState: () => 'IDLE',
          countQueueJobsByStatus: () => ({}),
          countNotificationsByStatus: () => ({ failed: 1 }),
          getOldestInFlightJob: () => undefined,
        }),
      }),
    );
    expect(one.warnings.join(' ')).toContain('1 photo notification(s)');
  });

  it('reports a missing HMAC secret separately from the mode', () => {
    // Two independent conditions: production mode makes the secret mandatory
    // at startup, but a service can be in any mode with or without one, and
    // an operator reading this needs to know which is true.
    const report = buildHealthReport(
      makeDeps({ nodeEnv: 'production', config: cfg({ CMS_IP_WHITELIST: [], WEBHOOK_HMAC_SECRET: '', NOTIFY_WEBHOOK_URL: '' }) }),
    );
    expect(report.webhookAuth).toBe('disabled');
    expect(report.warnings.join(' ')).toContain('WEBHOOK_HMAC_SECRET');
  });

  it('warns that no photo is delivered to anyone when NOTIFY_WEBHOOK_URL is empty', () => {
    // OBS-03 reverses the test that used to live here, which asserted the
    // opposite ("an empty NOTIFY_WEBHOOK_URL is a choice, not a fault, so it
    // never warns"). That reasoning is right in general and wrong for this one
    // key: sendPhotoLink() returns BEFORE enqueueNotification() when the URL is
    // empty, so no notification_record row is ever created, the `failed` count
    // stays 0 forever, and no other surface says that no guest is receiving a
    // photo. Phase 17 D-05; audit H9. The old test was deleted, not skipped.
    const report = buildHealthReport(
      makeDeps({ config: cfg({ CMS_IP_WHITELIST: [], WEBHOOK_HMAC_SECRET: 'x', NOTIFY_WEBHOOK_URL: '' }) }),
    );
    const mentioning = report.warnings.filter((w) => /NOTIFY_WEBHOOK_URL/.test(w));
    expect(mentioning).toHaveLength(1);
    expect(mentioning[0]).toMatch(/no photo/i);
    expect(report.status).toBe('degraded');
    // The older field is kept: a script already reading it must not break.
    expect(report.photoDelivery).toBe('disabled');
  });

  it('drops the OBS-03 warning and reads "configured" once NOTIFY_WEBHOOK_URL is set', () => {
    // The other branch. Production is empty today, which is exactly why this
    // one must not be left untested: it is the state the operator is meant to
    // reach.
    const report = buildHealthReport(makeDeps());
    expect(report.warnings.filter((w) => /NOTIFY_WEBHOOK_URL/.test(w))).toEqual([]);
    expect(report.photoDelivery).toBe('configured');
    expect(report.status).toBe('ok');
  });

  it('warns about the empty webhook even when notifications.failed is 0 (the H9 hole)', () => {
    // 0 failed does NOT mean every guest got a photo. With an empty URL no row
    // is ever created, so 0 is the only number the store can report.
    const report = buildHealthReport(
      makeDeps({
        store: storeWith({
          getBoothState: () => 'IDLE',
          countQueueJobsByStatus: () => ({ completed: 11 }),
          countNotificationsByStatus: () => ({ failed: 0 }),
          getOldestInFlightJob: () => undefined,
        }),
        config: cfg({ CMS_IP_WHITELIST: [], WEBHOOK_HMAC_SECRET: 'x', NOTIFY_WEBHOOK_URL: '' }),
      }),
    );
    expect(report.notifications.failed ?? 0).toBe(0);
    expect(report.warnings.filter((w) => /NOTIFY_WEBHOOK_URL/.test(w))).toHaveLength(1);
    expect(report.status).toBe('degraded');
  });

  it('carries no guest-identifying field of any kind', () => {
    // The whole reason the route can be widened to loopback without a session
    // check. Counts and enums only — assert on the serialised body, so a
    // nested field cannot slip past a key-by-key check.
    //
    // Run for BOTH webhook states: the OBS-03 warning only exists when the URL
    // is empty, so checking only the configured state would never read it.
    for (const url of [LOOPBACK_WEBHOOK, '']) {
      const body = JSON.stringify(
        buildHealthReport(
          makeDeps({
            store: storeWith({
              getBoothState: () => 'BUSY',
              countQueueJobsByStatus: () => ({ queued: 2, completed: 11 }),
              countNotificationsByStatus: () => ({ delivered: 5, failed: 6 }),
              getOldestInFlightJob: () => undefined,
            }),
            config: cfg({ CMS_IP_WHITELIST: [CMS_IP], WEBHOOK_HMAC_SECRET: 'a'.repeat(64), NOTIFY_WEBHOOK_URL: url }),
          }),
        ),
      );
      for (const forbidden of ['name', 'email', 'phone', 'jobId', 'photoUrl', 'guest', '@', 'fotoshare']) {
        expect(body.toLowerCase()).not.toContain(forbidden.toLowerCase());
      }
    }
  });
});

describe('a booth that is holding a job too long', () => {
  // The failure mode this exists for, found by a full-journey load test on
  // 2026-08-16: an Agent that connected, authenticated and answered every
  // heartbeat, but silently ignored a command action it did not recognise. The
  // job sat in 'dispatched' with the whole queue stopped behind it, while
  // isAgentOnline() reported true and nothing was logged for five minutes.
  //
  // These cases replace a `queue.stalled` check that could never fire — no
  // 'stalled' job status exists in this codebase, so the old branch was dead
  // code sitting exactly where the real check belonged.
  const NOW = 1_786_000_000_000;

  function withInFlight(ageMs: number, status = 'dispatched') {
    return makeDeps({
      now: () => NOW,
      store: storeWith({
        getBoothState: () => 'BUSY',
        countQueueJobsByStatus: () => ({ dispatched: 1, queued: 12 }),
        countNotificationsByStatus: () => ({ delivered: 4 }),
        getOldestInFlightJob: () => ({ id: 'ABC123', status, dispatchedAt: NOW - ageMs }),
      }),
    });
  }

  it('says nothing while a session is merely running', () => {
    // A real session is 30-60 seconds. Ninety must not warn, or the warning
    // fires on ordinary guests and stops meaning anything.
    const report = buildHealthReport(withInFlight(90_000));
    expect(report.warnings).toEqual([]);
    expect(report.status).toBe('ok');
  });

  it('warns once the hold outlasts any real session', () => {
    const report = buildHealthReport(withInFlight(200_000));
    expect(report.status).toBe('degraded');
    const text = report.warnings.join(' ');
    expect(text).toContain('ABC123');
    expect(text).toContain('200s');
    expect(text).toMatch(/queue is not advancing/i);
  });

  it('warns before the service itself gives up, not at the same moment', () => {
    // SESSION_TIMEOUT_MS is 300_000 — when startBusyTimer() stalls the job. A
    // warning that arrived then would tell an operator something they were
    // about to be told anyway. The default threshold is half that, so there is
    // real time to act.
    const report = buildHealthReport(withInFlight(160_000));
    expect(report.warnings.length).toBe(1);
    expect(buildHealthReport(withInFlight(140_000)).warnings).toEqual([]);
  });

  it('covers in_progress as well as dispatched', () => {
    // Both statuses mean "the booth owns this job". A guard that watched only
    // one would miss an Agent that acknowledged the command and then died.
    expect(buildHealthReport(withInFlight(200_000, 'in_progress')).warnings.length).toBe(1);
  });

  it('says nothing at all when the booth holds no job', () => {
    expect(buildHealthReport(makeDeps()).warnings).toEqual([]);
  });
});

describe('who may read /health', () => {
  it('serves an address on the CMS allow-list', async () => {
    const res = await request(appFor(makeDeps(), CMS_IP)).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('serves loopback even though loopback is not on the CMS list', async () => {
    // Deliberate: a monitoring check that must first be allow-listed from
    // off-box is a check nobody sets up. This is also the surface the same
    // audit found broken for /display-screen.
    for (const ip of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
      const res = await request(appFor(makeDeps(), ip)).get('/health');
      expect(res.status).toBe(200);
    }
  });

  it('refuses an address on neither list', async () => {
    // The address that actually probed this host on 2026-08-14.
    const res = await request(appFor(makeDeps(), OUTSIDE_IP)).get('/health');
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: 'Forbidden' });
    expect(JSON.stringify(res.body)).not.toContain('warnings');
  });

  it('an unset CMS allow-list narrows access to loopback rather than opening it', async () => {
    // isWhitelisted() treats an empty list as allow-everything — its
    // development escape hatch. Because this route unions the config list with
    // a non-empty loopback literal, the list it checks is never empty, so an
    // unset CMS_IP_WHITELIST cannot open this endpoint to the world.
    const deps = makeDeps({ config: cfg({ CMS_IP_WHITELIST: [], WEBHOOK_HMAC_SECRET: 'x', NOTIFY_WEBHOOK_URL: '' }) });
    expect((await request(appFor(deps, OUTSIDE_IP)).get('/health')).status).toBe(403);
    expect((await request(appFor(deps, '127.0.0.1')).get('/health')).status).toBe(200);
  });

  it('serves the OBS-03 warning through the real express route, still with HTTP 200', async () => {
    // Not just the pure function: the new branch has to survive the whole
    // route, including the IP gate and JSON serialisation.
    const deps = makeDeps({ config: cfg({ CMS_IP_WHITELIST: [CMS_IP], WEBHOOK_HMAC_SECRET: 'x', NOTIFY_WEBHOOK_URL: '' }) });
    const res = await request(appFor(deps, '127.0.0.1')).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('degraded');
    const mentioning = (res.body.warnings as string[]).filter((w) => /NOTIFY_WEBHOOK_URL/.test(w));
    expect(mentioning).toHaveLength(1);
    expect(res.body.photoDelivery).toBe('disabled');
  });

  it('answers 200 while degraded, so a naive uptime check does not read it as an outage', async () => {
    const deps = makeDeps({ nodeEnv: 'staging' });
    const res = await request(appFor(deps, CMS_IP)).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('degraded');
    expect(res.body.warnings.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// OBS-01 / OBS-02 / NOT-05 (Phase 17-04): /health compares what queue_job,
// notification_record, event_photo and pending_print each say about the same
// customer. `completed` is the server's claim about itself; before this nothing
// checked it, so a customer who was NEVER attempted was invisible (audit H9).
//
// The window is [now - lookback, now - grace], both bounds, computed once.
// test/health-reconciliation.test.ts proves the window against a real store;
// this block pins what buildHealthReport() does with the four numbers.
// ---------------------------------------------------------------------------
describe('reconciliation warnings (OBS-01 / OBS-02)', () => {
  const NOW = 1_790_000_000_000;

  function reconcileDeps(counts: { n?: number; p?: number; r?: number; u?: number }, over: Partial<HealthDeps> = {}) {
    return makeDeps({
      now: () => NOW,
      store: storeWith({
        countCompletedWithoutNotification: () => counts.n ?? 0,
        countCompletedWithoutEventPhoto: () => counts.p ?? 0,
        countResolvedPendingPrintsWithoutPhotoUrl: () => counts.r ?? 0,
        countCompletedWithUnknownCompletionTime: () => counts.u ?? 0,
      }),
      ...over,
    });
  }

  it('test 1: four zero reads raise no reconciliation warning and leave status ok', () => {
    const report = buildHealthReport(reconcileDeps({}));
    expect(report.warnings).toEqual([]);
    expect(report.status).toBe('ok');
  });

  it('test 2: completed jobs with no notification record raise one warning carrying the number', () => {
    const report = buildHealthReport(reconcileDeps({ n: 7 }));
    expect(report.status).toBe('degraded');
    expect(report.warnings).toHaveLength(1);
    expect(report.warnings[0]).toContain('7');
    // The consequence: they were told they were done, and nothing was ever attempted.
    expect(report.warnings[0]).toMatch(/notification record/i);
    expect(report.warnings[0]).toMatch(/never attempted|was ever attempted/i);
  });

  it('test 3: four non-zero reads raise four separate warnings, each with its own number', () => {
    const report = buildHealthReport(reconcileDeps({ n: 7, p: 13, r: 5, u: 2 }));
    expect(report.status).toBe('degraded');
    expect(report.warnings).toHaveLength(4);
    const by = (re: RegExp) => report.warnings.filter((w) => re.test(w));
    expect(by(/notification record/i)).toHaveLength(1);
    expect(by(/notification record/i)[0]).toContain('7');
    expect(by(/event photo/i)).toHaveLength(1);
    expect(by(/event photo/i)[0]).toContain('13');
    expect(by(/resolved/i)).toHaveLength(1);
    expect(by(/resolved/i)[0]).toContain('5');
    expect(by(/completion time/i)).toHaveLength(1);
    expect(by(/completion time/i)[0]).toContain('2');
  });

  it('test 4: the window is computed once and the three windowed reads receive the same pair', () => {
    const a = vi.fn(() => 0);
    const b = vi.fn(() => 0);
    const c = vi.fn(() => 0);
    // A clock that moves on every call: if buildHealthReport() read it once per
    // query the three pairs below would differ.
    let ticks = 0;
    const deps = makeDeps({
      now: () => NOW + 1_000 * ticks++,
      store: storeWith({
        countCompletedWithoutNotification: a,
        countCompletedWithoutEventPhoto: b,
        countResolvedPendingPrintsWithoutPhotoUrl: c,
      }),
    });
    buildHealthReport(deps);
    const from = NOW - WINDOW_LOOKBACK_MS;
    const to = NOW - WINDOW_GRACE_MS;
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    expect(c).toHaveBeenCalledTimes(1);
    expect(a.mock.calls[0]).toEqual([from, to]);
    expect(b.mock.calls[0]).toEqual([from, to]);
    expect(c.mock.calls[0]).toEqual([from, to]);
  });

  it('test 5: lookback <= grace is a warning of its own and status is degraded, not ok with four zeros', () => {
    for (const lookback of [WINDOW_GRACE_MS, WINDOW_GRACE_MS - 1, 0]) {
      const report = buildHealthReport(
        reconcileDeps({}, { config: cfg({ HEALTH_RECONCILE_LOOKBACK_MS: lookback }) }),
      );
      expect(report.status).toBe('degraded');
      const w = report.warnings.filter((x) => /HEALTH_RECONCILE_LOOKBACK_MS/.test(x));
      expect(w).toHaveLength(1);
      expect(w[0]).toMatch(/not (being )?observ|nothing is observed|disabled/i);
    }
  });

  it('test 5b: a window that is not a number is also unobservable, never a quiet pass', () => {
    // toNum() falls back on garbage, but a hand-built config (or a future
    // loader change) can still hand over NaN or Infinity; `to <= from` is false
    // for NaN, so without the finiteness check four zeros would read as healthy.
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const report = buildHealthReport(reconcileDeps({}, { config: cfg({ HEALTH_RECONCILE_LOOKBACK_MS: bad }) }));
      expect(report.status).toBe('degraded');
      expect(report.warnings.filter((x) => /HEALTH_RECONCILE_LOOKBACK_MS/.test(x))).toHaveLength(1);
    }
  });

  it('test 5c: an empty window still asks the fourth read, because it has no window to lose', () => {
    const u = vi.fn(() => 3);
    const report = buildHealthReport(
      makeDeps({
        now: () => NOW,
        config: cfg({ HEALTH_RECONCILE_LOOKBACK_MS: WINDOW_GRACE_MS }),
        store: storeWith({ countCompletedWithUnknownCompletionTime: u }),
      }),
    );
    expect(u).toHaveBeenCalledTimes(1);
    expect(report.warnings.filter((x) => /completion time/i.test(x))).toHaveLength(1);
  });

  it('test 6: the fourth read takes no argument and warns when non-zero', () => {
    const u = vi.fn((..._args: unknown[]) => 2);
    const report = buildHealthReport(
      makeDeps({ now: () => NOW, store: storeWith({ countCompletedWithUnknownCompletionTime: u as () => number }) }),
    );
    expect(u).toHaveBeenCalledTimes(1);
    expect(u.mock.calls[0]).toEqual([]);
    expect(report.status).toBe('degraded');
    expect(report.warnings.filter((x) => /completion time/i.test(x))).toHaveLength(1);
  });

  it('test 7: an empty ALERT_WEBHOOK_URL raises exactly one warning; a set one raises none (NOT-05, operational half)', () => {
    const empty = buildHealthReport(makeDeps({ config: cfg({ ALERT_WEBHOOK_URL: '' }) }));
    const mentioning = empty.warnings.filter((w) => /ALERT_WEBHOOK_URL/.test(w));
    expect(mentioning).toHaveLength(1);
    expect(mentioning[0]).toMatch(/go nowhere|nowhere/i);
    expect(empty.status).toBe('degraded');

    const set = buildHealthReport(makeDeps());
    expect(set.warnings.filter((w) => /ALERT_WEBHOOK_URL/.test(w))).toEqual([]);
    expect(set.status).toBe('ok');
  });

  it('test 7b: the two webhook warnings are independent — setting one does not silence the other', () => {
    const onlyAlertEmpty = buildHealthReport(makeDeps({ config: cfg({ ALERT_WEBHOOK_URL: '' }) }));
    expect(onlyAlertEmpty.warnings.filter((w) => /NOTIFY_WEBHOOK_URL/.test(w))).toEqual([]);
    const onlyPhotoEmpty = buildHealthReport(makeDeps({ config: cfg({ NOTIFY_WEBHOOK_URL: '' }) }));
    expect(onlyPhotoEmpty.warnings.filter((w) => /ALERT_WEBHOOK_URL/.test(w))).toEqual([]);
  });

  it('test 8: carries no guest-identifying field of any kind, with all four counts non-zero and every other warning on', () => {
    // The serialised body, not key-by-key. Audit H9 asked for four COUNTS; an id
    // in these strings would be a capability for GET /status/:jobId (header of
    // healthRoute.ts). Run with the window disabled as well, so that branch's
    // text is read too.
    for (const lookback of [WINDOW_LOOKBACK_MS, WINDOW_GRACE_MS]) {
      const body = JSON.stringify(
        buildHealthReport(
          reconcileDeps(
            { n: 33, p: 20, r: 12, u: 4 },
            {
              nodeEnv: 'staging',
              config: cfg({
                WEBHOOK_HMAC_SECRET: '',
                NOTIFY_WEBHOOK_URL: '',
                ALERT_WEBHOOK_URL: '',
                HEALTH_RECONCILE_LOOKBACK_MS: lookback,
              }),
            },
          ),
        ),
      );
      for (const forbidden of ['name', 'email', 'phone', 'jobId', 'photoUrl', 'guest', '@', 'fotoshare']) {
        expect(body.toLowerCase()).not.toContain(forbidden.toLowerCase());
      }
    }
  });

  it('test 9: GET /health answers HTTP 200 while degraded by a reconciliation count', async () => {
    const deps = reconcileDeps({ n: 33, p: 20, r: 12 });
    const res = await request(appFor(deps, '127.0.0.1')).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('degraded');
    expect(res.body.warnings).toHaveLength(3);
  });
});

describe('queue holds on /health (Lane Q getters, wired at merge)', () => {
  it('warns while the queue is held on a dslrBooth config fault', () => {
    const report = buildHealthReport(makeDeps({ boothFault: () => true }));
    expect(report.warnings).toEqual([expect.stringContaining('dslrBooth configuration fault')]);
  });

  it('warns with the count of queued jobs the active-event gate holds back', () => {
    const report = buildHealthReport(makeDeps({ queuedBlockedByEventGate: () => 4 }));
    expect(report.warnings).toEqual([expect.stringMatching(/^4 queued job\(s\)/)]);
  });

  it('is quiet when both are clear or not wired', () => {
    expect(buildHealthReport(makeDeps({ boothFault: () => false, queuedBlockedByEventGate: () => 0 })).warnings).toEqual([]);
    expect(buildHealthReport(makeDeps()).warnings).toEqual([]);
  });
});

describe('disk space on /health (audit 2026-11-29 follow-up)', () => {
  const disk = (freeRatio: () => number) => ({ freeRatio, minFreePct: 10 });

  it('warns when the data disk has less free space than HEALTH_DISK_MIN_FREE_PCT', () => {
    const report = buildHealthReport(makeDeps({ disk: disk(() => 0.07) }));
    expect(report.status).toBe('degraded');
    expect(report.warnings).toEqual([expect.stringMatching(/^Only 7% of the data disk is free/)]);
  });

  it('is quiet above the threshold', () => {
    expect(buildHealthReport(makeDeps({ disk: disk(() => 0.5) })).warnings).toEqual([]);
  });

  it('says so when free space cannot be read, instead of passing silently', () => {
    const report = buildHealthReport(makeDeps({ disk: disk(() => { throw new Error('ENOENT'); }) }));
    expect(report.warnings).toEqual([expect.stringContaining('could not be read')]);
  });
});

describe('K6: refused second Agent connections on /health', () => {
  const NOW = 1_800_000_000_000;
  const agent = (count: number, lastAt: number | null) => ({
    isAgentOnline: () => true,
    getRefusedConnections: () => ({ count, lastAt }),
  });

  it('warns with the count while the last refusal is under 15 minutes old', () => {
    const report = buildHealthReport(makeDeps({ now: () => NOW, agent: agent(3, NOW - 60_000) }));
    expect(report.status).toBe('degraded');
    expect(report.warnings).toEqual([expect.stringMatching(/^3 Agent connection\(s\) were refused/)]);
  });

  it('is quiet once the last refusal is older, or when nothing was refused', () => {
    expect(buildHealthReport(makeDeps({ now: () => NOW, agent: agent(3, NOW - 16 * 60_000) })).warnings).toEqual([]);
    expect(buildHealthReport(makeDeps({ now: () => NOW, agent: agent(0, null) })).warnings).toEqual([]);
  });
});
