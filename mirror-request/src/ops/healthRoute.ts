import { Router, Request, Response } from 'express';
import { clientIp, isWhitelisted } from '../security/ipAllowlist';
import { labelLogger } from '../logging/logger';

const log = labelLogger('health');

/**
 * The service-level health endpoint (`GET /health`).
 *
 * WHY THIS EXISTS AT ALL. Before it, three separate failures were live on the
 * production host at once — the process running with NODE_ENV=staging so its
 * own production fail-fast never fired, six notifications dead at three
 * attempts each against a port nothing listened on, and an internet-facing
 * bind being probed from outside. Every one of them was recoverable in
 * minutes. What made them dangerous was not severity but silence: each one
 * was recorded ONLY as a line in a rotating log file. Nothing polled, nothing
 * alerted, no page displayed a number that was wrong. The room screen looked
 * perfect throughout.
 *
 * So the thing this endpoint owes an operator is not a liveness probe — pm2
 * already knows whether the process is up. It is the answer to "is anything
 * quietly broken right now", in a form a person can read in five seconds and
 * a script can poll. `warnings` is therefore the payload; the counts exist to
 * justify each warning, not the other way round.
 *
 * WHAT IT DELIBERATELY DOES NOT CONTAIN. No guest name, email, phone or photo
 * URL — only COUNT(*) aggregates and enum-ish scalars (see the store methods'
 * own header note). That is what makes it safe to widen access to loopback
 * below. Keep it that way: the moment a single guest-identifying field is
 * added here, the access decision underneath has to be re-argued.
 *
 * ONE EXCEPTION, and it is a real one: the stuck-booth warning names the job
 * id it is complaining about. That id is not guest data, but it IS the lookup
 * key for `GET /status/:jobId`, so it is a capability rather than a mere
 * label. It is included anyway because a warning that says a job is stuck
 * without saying WHICH job cannot be acted on, and because the only readers
 * are loopback and the operator subnet — the same audience the CMS already
 * shows every guest's full record to. Do not extend this to a list of ids.
 *
 * ACCESS. Loopback ∪ CMS_IP_WHITELIST, and NOT the display list. The two
 * additions over a bare CMS gate are deliberate and each has a reason:
 *
 *   - loopback, because a monitoring check that must first be allow-listed
 *     from off-box is a check nobody sets up. `curl localhost:3002/health`
 *     from the machine itself has to work, or this endpoint will go the same
 *     way as the log file it replaces. This is also the surface that was
 *     found broken for /display-screen in the same audit (127.0.0.1 was not
 *     on any list, so the host could not probe itself at all).
 *   - the CMS list rather than the display list, because this is operator
 *     information. A TV in the venue has no business reading it, and the
 *     rooms those two lists describe are not the same room (D-13).
 *
 * No session check on top of the IP gate, unlike /cms. That is a real
 * loosening and it is bounded by the paragraph above: an endpoint carrying no
 * identifying data, reachable only from the operator's own subnet or the
 * host itself, is worth strictly less to an attacker than the login page
 * already sitting on the same list — and requiring a session would make the
 * loopback case (a cron job, a monitoring agent) impossible to use.
 */

/**
 * What /health needs to know about ingestion (OBS-04, audit H6). Structural, so
 * DBPoller satisfies it without this file importing it. Four scalar fields and
 * nothing else on purpose: the report below carries no host, user, password or
 * error text, and a status shape that cannot hold them cannot leak them.
 */
export interface IngestionStatusSource {
  getStatus(): {
    state: 'disabled' | 'unavailable' | 'running';
    lastSuccessAt: number | null;
    consecutiveFailures: number;
    intervalMs: number;
    /** D4: a count of rows the hourly reconciliation had to ingest, never the ids. */
    reconcileRecovered?: number;
    /** Multi-event §6: the last cycle failed on a column the VIEW lacks (a flag, never the error text). */
    viewMissingColumns?: boolean;
  };
}

/** One booth as /health shows it. `fault` is a fixed label, never the Agent's error text (it can carry the Local API URL). */
export interface HealthBooth {
  boothId: string;
  name: string;
  eventId: string | null;
  agentOnline: boolean;
  boothState: string;
  fault?: string;
  queued: number;
}

export interface HealthDeps {
  store: {
    getBoothState(): string;
    countQueueJobsByStatus(): Record<string, number>;
    countNotificationsByStatus(): Record<string, number>;
    getOldestInFlightJob(): { id: string; status: string; dispatchedAt: number } | undefined;
    // OBS-01 / OBS-02 (17-02 delivered all four on LocalStore). Structural, so
    // LocalStore satisfies this without app.ts changing: the three windowed
    // reads take a REQUIRED [fromMs, toMs]; the fourth deliberately takes none.
    countCompletedWithoutNotification(fromMs: number, toMs: number): number;
    countCompletedWithoutEventPhoto(fromMs: number, toMs: number): number;
    countResolvedPendingPrintsWithoutPhotoUrl(fromMs: number, toMs: number): number;
    countCompletedWithUnknownCompletionTime(): number;
    countFailedJobs(fromMs: number, toMs: number): number;
    countSessionsWithoutProcessingStart(fromMs: number, toMs: number): number;
  } & PhotoStreakStore;
  // getRefusedConnections is optional only so hand-built fixtures without it
  // still run; AgentServer always has it.
  agent: { isAgentOnline(): boolean; getRefusedConnections?(): { count: number; lastAt: number | null } };
  // Every key arrives through here and never through getConfig(): this file has
  // never read configuration directly, which is what lets every test build a
  // complete one without touching a real .env.
  config: {
    CMS_IP_WHITELIST: string[];
    WEBHOOK_HMAC_SECRET: string;
    NOTIFY_WEBHOOK_URL: string;
    ALERT_WEBHOOK_URL: string;
    HEALTH_RECONCILE_GRACE_MS: number;
    HEALTH_RECONCILE_LOOKBACK_MS: number;
    PHOTO_STREAK_THRESHOLD: number;
  };
  nodeEnv?: string;
  /** Injected so a test can assert an exact uptime without waiting. */
  uptimeSeconds?: () => number;
  /** Injected for the same reason — an in-flight age must be assertable. */
  now?: () => number;
  /**
   * How long the booth may hold one job before the report calls it stuck.
   * Defaults to half of SESSION_TIMEOUT_MS's shipped value.
   *
   * Half, deliberately. SESSION_TIMEOUT_MS is when the SERVICE gives up and
   * stalls the job; a warning that fired at the same moment would tell an
   * operator something they were about to be told anyway, too late to act on.
   * Firing at half gives roughly two and a half minutes of warning while
   * staying far above a real session — measured at 30-60 seconds — so an
   * ordinary guest never trips it.
   */
  inFlightWarnMs?: number;
  /**
   * OBS-04: the DB poller's own status. OPTIONAL, deliberately: absent means
   * "no ingestion information", which is NOT a warning. Every existing fixture
   * omits it and four assertions of the form `expect(report.warnings).toEqual([])`
   * in health-endpoint.test.ts mean "nothing is wrong" only while that holds.
   * Production cannot omit it - ServiceDeps.poller is required, so `tsc` refuses
   * a src/index.ts that forgets to pass it.
   */
  ingestion?: IngestionStatusSource;
  /**
   * How many poll intervals without a completed poll before the report calls
   * ingestion stalled. Defaults to DEFAULT_INGESTION_STALE_CYCLES.
   *
   * Ten cycles, which is about 30 seconds at the shipped DB_POLL_INTERVAL_MS of
   * 3000 (config.ts). Wide enough that one slow or retried MySQL round trip does
   * not raise an alarm on a page that is meant to be quiet; narrow enough that a
   * dead ingestion is reported within half a minute rather than at the next
   * morning check. The number is [ASSUMED]: there is no measurement of real poll
   * latency on this host, so it is a named constant behind this seam rather than
   * a literal inside the expression - it can be tuned without touching the logic.
   * Too small gives false alarms when MySQL is merely slow; too large detects late.
   */
  ingestionStaleCycles?: number;
  /**
   * Free space on the disk holding the SQLite file. A full disk makes every
   * write throw (SQLITE_FULL) and crash-loops the service. Optional so
   * hand-built fixtures without it stay quiet; app.ts always passes it.
   */
  disk?: { freeRatio(): number; minFreePct: number };
  /** Multi-event §5.6: every booth (absent = not wired, as in hand-built fixtures; app.ts always passes it). */
  booths?: () => HealthBooth[];
  /** CMS events with is_open = 1. */
  openEvents?: () => Array<{ id: string; name: string }>;
  /** Tickets of the last 24 h with no job whose ets_web event code no CMS event carries (null = no code). */
  unlinkedEtsEvents?: () => Array<{ etsEventCode: string | null; tickets24h: number }>;
}

const DEFAULT_INFLIGHT_WARN_MS = 150_000;

/**
 * PHO-06: the stable identifier of the upload-streak warning. Every assertion
 * about that warning matches on THIS prefix, never on `warnings.length` or
 * `status`: the OBS-02 warning below fires on the same data from the FIRST job,
 * so a count of warnings cannot tell "two jobs" from "three".
 */
export const PHOTO_STREAK_WARNING_PREFIX = 'Possible upload backlog on the booth:';

/**
 * The PHO-06 text. The ONLY value interpolated is the threshold N, which is
 * configuration and not a person's data: no job id, name, e-mail, phone number
 * or URL ever goes in here (audit H9 asked /health for numbers only).
 *
 * It says what it is. There is no API to ask dslrBooth about its upload queue,
 * so this is an INFERENCE from server-side data and not a state read; N guests
 * in a row walking away gives exactly the same shape, so it can be harmless. It
 * points at one place to confirm (Settings -> Sharing Status -> Uploads on the
 * booth machine) and does NOT describe what that screen looks like when things
 * are fine: that has not been measured (MEA-03). The last sentence records the
 * assumption the signal rests on: auto-print is OFF.
 */
function photoStreakWarning(threshold: number): string {
  return (
    `${PHOTO_STREAK_WARNING_PREFIX} the last ${threshold} finished jobs in a row have no photo link although the ` +
    'booth kept capturing normally. This is an inference from server-side data, not a state read from dslrBooth ' +
    '(no API can be asked for its upload status), and it may be harmless: that many guests in a row may simply ' +
    'have walked away. To confirm, open Settings → Sharing Status → Uploads on the booth machine. ' +
    'It assumes auto-print is OFF; with auto-print on, jobs pass through printing without a link and this can false-alarm.'
  );
}
const DEFAULT_INGESTION_STALE_CYCLES = 10;

export interface HealthReport {
  status: 'ok' | 'degraded';
  mode: string;
  webhookAuth: 'enforced' | 'disabled';
  photoDelivery: 'configured' | 'disabled';
  uptimeSeconds: number;
  boothState: string;
  agentOnline: boolean;
  queue: Record<string, number>;
  notifications: Record<string, number>;
  /**
   * OBS-04. Present only when the poller was supplied. `ageMs` is time since the
   * last COMPLETED poll (null before the first one) - never time since the stored
   * cursor moved, which is old by design outside event hours.
   */
  ingestion?: { state: string; ageMs: number | null; consecutiveFailures: number };
  booths: HealthBooth[];
  warnings: string[];
  /** Worth knowing, never degraded. */
  notices: string[];
}

export function buildHealthReport(deps: HealthDeps): HealthReport {
  const mode = deps.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const queue = deps.store.countQueueJobsByStatus();
  const notifications = deps.store.countNotificationsByStatus();
  const warnings: string[] = [];

  // The exact condition that was live and unreported. Phrased as the
  // consequence ("signature verification is off"), not the cause
  // ("NODE_ENV is staging"), because the consequence is what an operator
  // has to weigh and the cause is one line further down the same object.
  if (mode !== 'production') {
    warnings.push(
      `Service is running in "${mode}" mode, not production: webhook signature verification and the ` +
        `production configuration fail-fast are both inactive.`,
    );
  }
  if (!deps.config.WEBHOOK_HMAC_SECRET) {
    warnings.push('WEBHOOK_HMAC_SECRET is not configured: /on-register accepts unsigned requests.');
  }

  // A permanently failed notification is the one failure in this service
  // that is invisible from every screen: the queue advances, the booth frees,
  // the wall updates, and the guest's photo simply never leaves. It is
  // surfaced as a warning at any count above zero, with no threshold — a
  // threshold here would just be a smaller silence.
  const failed = notifications.failed ?? 0;
  if (failed > 0) {
    warnings.push(`${failed} photo notification(s) have permanently failed after exhausting their retries.`);
  }

  // OBS-03 reverses one argument this file's own history made — see the block
  // on `photoDelivery` below for the quotation and the reason. The branch sits
  // HERE, above the `return`, because `status` is computed from
  // `warnings.length` INSIDE the return block: a push placed after it would add
  // a line to `warnings` and never move `status` off 'ok'.
  //
  // The text is a constant on purpose. There is nothing to interpolate and
  // nothing that should be: this endpoint carries no guest-identifying data
  // (header, above), and the one exception it makes is the stuck-booth warning,
  // which is an exception only because it cannot be acted on without an id.
  if (!deps.config.NOTIFY_WEBHOOK_URL) {
    warnings.push(
      'NOTIFY_WEBHOOK_URL is not configured: no photo is being delivered to anyone. ' +
        'No notification row is ever created in this state, so the failed count above stays at 0 ' +
        'and cannot show it. Set NOTIFY_WEBHOOK_URL to a receiver to start delivering.',
    );
  }

  // A job the booth has held far too long.
  //
  // This replaces a `queue.stalled` check that could never fire: there is no
  // 'stalled' job status in this codebase. A stall routes through
  // handleStall() to requeueWithRetry() ('queued') or failJob() ('failed'),
  // and the six statuses that exist are queued / dispatched / in_progress /
  // completed / failed / no_photo. The old branch read plausibly and was dead
  // code — worse, it occupied the place where the real check belonged.
  //
  // Age, not count, because the condition worth reporting is not "a job is
  // in flight" (that is a booth doing its job) but "a job has been in flight
  // longer than any real session lasts". That is the only externally visible
  // difference between a guest posing and an Agent that is connected,
  // authenticated, answering heartbeats, and silently not acting.
  const inFlight = deps.store.getOldestInFlightJob();
  const nowMs = (deps.now ?? Date.now)();
  const warnAfterMs = deps.inFlightWarnMs ?? DEFAULT_INFLIGHT_WARN_MS;
  if (inFlight && nowMs - inFlight.dispatchedAt > warnAfterMs) {
    const heldSec = Math.round((nowMs - inFlight.dispatchedAt) / 1000);
    warnings.push(
      `The booth has held job ${inFlight.id} in "${inFlight.status}" for ${heldSec}s — ` +
        `far longer than a session takes. The queue is not advancing behind it.`,
    );
  }

  // Multi-event §5.6, one line per booth/event so healthAlert.sh keys each one.
  // Booth and event names are operator-set labels, not guest data.
  const booths = deps.booths?.() ?? [];
  const openEvents = deps.openEvents?.() ?? [];
  for (const b of booths) {
    const ev = openEvents.find((e) => e.id === b.eventId);
    if (ev && !b.agentOnline) {
      warnings.push(
        `Booth "${b.name}" serves open event "${ev.name}" but its Agent is offline: that event's guests are queued ` +
          'and nobody is called.',
      );
    }
    if (b.fault) {
      warnings.push(
        `Booth "${b.name}": the queue is held on a dslrBooth configuration fault (${b.fault}): ` +
          'no guest is dispatched until the booth is fixed.',
      );
    }
  }
  for (const ev of openEvents) {
    if (!booths.some((b) => b.eventId === ev.id)) {
      warnings.push(`Event "${ev.name}" is open but has no booth attached: its guests are queued and nobody is called.`);
    }
  }
  // Notices, not warnings: a forgotten link is worth knowing but must not page (healthAlert.sh reads warnings only).
  const notices = (deps.unlinkedEtsEvents?.() ?? []).map(({ etsEventCode, tickets24h }) =>
    `${tickets24h} ticket(s) checked in over the last 24 h ` +
      (etsEventCode === null ? 'with no ets event code' : `for ets event ${etsEventCode} are not linked to any CMS event`) +
      ': they got no job.');

  if (deps.disk) {
    let freePct: number | null;
    try {
      freePct = Math.floor(deps.disk.freeRatio() * 100);
    } catch {
      freePct = null;
    }
    if (freePct === null || !Number.isFinite(freePct)) {
      warnings.push('Free space on the data disk could not be read, so a filling disk would NOT be reported.');
    } else if (freePct < deps.disk.minFreePct) {
      warnings.push(
        `Only ${freePct}% of the data disk is free (threshold ${deps.disk.minFreePct}%): when it fills, every ` +
          'database write fails and the service crash-loops. Free space (old logs, backups, photos) now.',
      );
    }
  }

  // K6: a refused Agent connection means a second Agent on the same token (or
  // a reconnect that raced a half-open socket). Reported while recent, so a
  // one-off blip clears itself instead of keeping the page red until restart.
  const refused = deps.agent.getRefusedConnections?.();
  if (refused && refused.lastAt !== null && nowMs - refused.lastAt < 15 * 60_000) {
    warnings.push(
      `${refused.count} Agent connection(s) were refused since start because another Agent was live on the ` +
        'same AGENT_WS_TOKEN (last one under 15 minutes ago). Two booths must not share one token.',
    );
  }

  // OBS-01 / OBS-02 (audit H9): `completed` is the server's claim about itself,
  // and this is the first place anything compares it with the other tables.
  // The failure it exists for is the most common way a photo is lost and the one
  // `failed > 0` above is blind to — a customer who was NEVER attempted has no
  // notification row at all, so no count of failures can ever include them.
  //
  // The window is [now - lookback, now - grace]. Both bounds, deliberately, and
  // for opposite reasons:
  //
  //   - the upper bound (grace, 5 minutes by default) because a job that
  //     completed a moment ago has not yet had time to gain its event_photo or
  //     its notification row; reporting it would raise a false alarm on every
  //     customer mid-shot, and a health page that is red during the event is one
  //     the operator learns to ignore (audit H9's own trade-off).
  //   - the lower bound (lookback, 24 hours by default) because 33 historical
  //     `completed` jobs have no notification row and never will. Without it
  //     /health would sit at 'degraded' for ever, and a health page that is
  //     always red teaches people not to read it — the one outcome this file's
  //     header says it is built to avoid (D-06).
  //
  // Computed ONCE, from the `nowMs` above, and the same pair goes to all three
  // windowed reads, so the three numbers describe the same stretch of time.
  // Three calls with three clocks would be three facts that disagree on one
  // report. `deps.now` rather than a second clock read, so a test can pin it.
  const windowFrom = nowMs - deps.config.HEALTH_RECONCILE_LOOKBACK_MS;
  const windowTo = nowMs - deps.config.HEALTH_RECONCILE_GRACE_MS;
  if (!Number.isFinite(windowFrom) || !Number.isFinite(windowTo) || windowTo <= windowFrom) {
    // Fail closed. An empty window (lookback <= grace) makes the three reads
    // return 0 because NOTHING WAS OBSERVED, not because nothing is wrong; the
    // non-finite arm is the same state reached by a bad number, where
    // `windowTo <= windowFrom` would be false for NaN and let four zeros read as
    // health. Reporting 'ok' here would be a gate that passes on a state it
    // cannot observe. The three reads are not called: their answer is known to
    // be meaningless.
    warnings.push(
      'The reconciliation check is disabled: its window is empty or invalid (HEALTH_RECONCILE_LOOKBACK_MS must ' +
        'be larger than HEALTH_RECONCILE_GRACE_MS, and both must be numbers). Completed jobs are NOT being checked ' +
        'against notifications, event photos or resolved print slots, so the absence of other warnings here proves nothing.',
    );
  } else {
    // COUNTs only, never an id (header, above; audit H9 asked for exactly four
    // numbers). The id exception made for the stuck booth rests on "cannot be
    // acted on without it", and that does not hold for a count.
    const noNotification = deps.store.countCompletedWithoutNotification(windowFrom, windowTo);
    if (noNotification > 0) {
      warnings.push(
        `${noNotification} completed job(s) have no notification record: those customers were told they were ` +
          'done, but no photo link was ever attempted for them.',
      );
    }
    const noEventPhoto = deps.store.countCompletedWithoutEventPhoto(windowFrom, windowTo);
    if (noEventPhoto > 0) {
      warnings.push(
        `${noEventPhoto} completed job(s) have no event photo recorded: the shot never reached the event wall.`,
      );
    }
    const printNoPhoto = deps.store.countResolvedPendingPrintsWithoutPhotoUrl(windowFrom, windowTo);
    if (printNoPhoto > 0) {
      warnings.push(
        `${printNoPhoto} print slot(s) were resolved with no photo link: the signature of an upload that ` +
          'arrived late and was attributed to the wrong customer.',
      );
    }
    // D6: a failed job is final, so no grace - the window runs to now.
    const failedJobs = deps.store.countFailedJobs(windowFrom, nowMs);
    if (failedJobs > 0) {
      warnings.push(
        `${failedJobs} job(s) ended failed in the last ${Math.round(deps.config.HEALTH_RECONCILE_LOOKBACK_MS / 3_600_000)} h: ` +
          'those guests left the queue without a photo (see stall_reason; a dslrBooth fault fails guests one by one).',
      );
    }
    // D10: 10 minutes is far past any real session (30-60 s measured).
    const untriggered = deps.store.countSessionsWithoutProcessingStart(windowFrom, nowMs - 10 * 60_000);
    if (untriggered > 0) {
      warnings.push(
        `${untriggered} session(s) started but saw no processing_start within 10 minutes: a dslrBooth trigger may ` +
          'have been lost (Agent down or not reachable on the booth), or the guest walked away before the shot.',
      );
    }
    // PHO-06 (audit H10): the SAME pair of bounds as the three reads above, so
    // all four describe one stretch of time, and INSIDE this branch, so a window
    // that cannot be observed never reaches it (an empty read there would mean
    // "not observed", and be read as "fine"). Recomputed from one SQL read on
    // every call and kept in no variable that outlives it: two concurrent polls
    // must agree, and an in-memory "already warned" flag would reset on every
    // restart. The length is compared with `===`, not `>=`, because the read is
    // already cut at the threshold.
    const streakThreshold = deps.config.PHOTO_STREAK_THRESHOLD;
    if (!Number.isInteger(streakThreshold) || streakThreshold < 1) {
      // A threshold of 0 would make `[].every(...)` true and raise the warning on
      // every poll with no data at all; NaN would never raise it. Neither is a
      // reading, so say the check is off rather than let silence read as health.
      warnings.push(
        'The upload-streak check is disabled: PHOTO_STREAK_THRESHOLD must be a whole number of at least 1, so a run ' +
          'of jobs finished without a photo link would NOT be reported.',
      );
    } else {
      const photoFlags = deps.store.getRecentResolvedPrintPhotoFlags(windowFrom, windowTo, streakThreshold);
      if (photoFlags.length === streakThreshold && photoFlags.every(Boolean)) {
        warnings.push(photoStreakWarning(streakThreshold));
      }
    }
  }
  // The one read with no window, on purpose: a `completed` job with no
  // completed_at lies inside no window at all, so if it were windowed too the
  // three reads above would silently skip exactly the rows that cannot be
  // observed. It is therefore asked even when the window is empty — it has no
  // window to lose. Measured 0 rows on production 2026-10-05.
  const noCompletionTime = deps.store.countCompletedWithUnknownCompletionTime();
  if (noCompletionTime > 0) {
    warnings.push(
      `${noCompletionTime} completed job(s) have no completion time, so no reconciliation window can see them.`,
    );
  }

  // NOT-05, operational half. Since 17-03 the alert channel reads ALERT_WEBHOOK_URL
  // and nothing else: it no longer falls back to NOTIFY_WEBHOOK_URL (a system alert
  // must never travel the customer-photo channel, nor the reverse — D-07). That
  // closed one leak and opened one silence: an empty key now means a system alert
  // reaches nobody, and the service stays up and looks fine while it does. This
  // phase created that silence, so this phase says it out loud. Constant text for
  // the same reason as the OBS-03 branch above.
  if (!deps.config.ALERT_WEBHOOK_URL) {
    warnings.push(
      'ALERT_WEBHOOK_URL is not configured: system alerts (for example a view-probe failure such as ' +
        'ER_VIEW_INVALID) go nowhere. The alert channel no longer falls back to the photo-delivery webhook, so ' +
        'nothing else carries them. Set ALERT_WEBHOOK_URL to an operator receiver.',
    );
  }

  // OBS-04 (audit H6): ingestion can die for good and the service looks fine -
  // two branches in DBPoller.start() turn polling off and only write a log
  // line. One rule, no per-state special case:
  //   - 'unavailable' (the driver or pool could not be created)   -> warn now
  //   - 'running' and the last COMPLETED poll is older than
  //     cycles * intervalMs                                         -> warn
  //   - 'disabled' (no DB_USER)                                     -> warn only in
  //     production: DB_USER defaults to a real account there, so empty means
  //     something is wrong; a webhook-only setup elsewhere would otherwise read
  //     'degraded' for ever, and a page that is always red is not read.
  // The age is measured from the poll that completed, never from the stored
  // cursor (it only moves when a new row arrives, so it is old all night), and a
  // poller that has never succeeded is graced by this process's uptime instead
  // of a new startedAt field. The age reuses the `nowMs` read above (the one
  // clock in this file is `(deps.now ?? Date.now)()`), so the poll age and the
  // in-flight age describe the same instant.
  //
  // The push sits HERE, above the `return`, for the same reason as the OBS-03
  // branch: `status` is computed from `warnings.length` INSIDE the return block,
  // and a push placed after it would add a line and leave `status` at 'ok'.
  //
  // Constant text plus counts. Nothing from the poller's error, host, user or
  // password can reach this string: the status shape has no field to carry them.
  let ingestionReport: HealthReport['ingestion'];
  if (deps.ingestion) {
    const ing = deps.ingestion.getStatus();
    const uptimeMs = Math.floor((deps.uptimeSeconds ?? (() => process.uptime()))()) * 1000;
    const ageMs = ing.lastSuccessAt === null ? null : Math.max(0, nowMs - ing.lastSuccessAt);
    ingestionReport = { state: ing.state, ageMs, consecutiveFailures: ing.consecutiveFailures };
    const staleAfterMs = (deps.ingestionStaleCycles ?? DEFAULT_INGESTION_STALE_CYCLES) * ing.intervalMs;
    const effectiveAgeMs = ageMs ?? uptimeMs;
    if (ing.viewMissingColumns) {
      warnings.push(
        'Database ingestion is stopped: the registrations VIEW lacks the columns this version reads. Run ' +
          'docs/migrations/07-registrations-event.sql on the backend database; nothing is ingested until then.',
      );
    } else if (ing.state === 'unavailable') {
      warnings.push(
        `Database ingestion is unavailable: the poller could not start (${ing.consecutiveFailures} failed cycle(s)). ` +
          'New registrations from the backend database are NOT entering the queue.',
      );
    } else if (ing.state === 'running' && effectiveAgeMs > staleAfterMs) {
      warnings.push(
        `Database ingestion has not completed a poll for ${Math.round(effectiveAgeMs / 1000)}s ` +
          `(${ing.consecutiveFailures} consecutive failed cycle(s)): new registrations from the backend ` +
          'database are NOT entering the queue.',
      );
    } else if (ing.state === 'disabled' && mode === 'production') {
      warnings.push(
        'Database ingestion is disabled (no DB_USER configured) in production: new registrations from the ' +
          'backend database are NOT entering the queue.',
      );
    }
    if ((ing.reconcileRecovered ?? 0) > 0) {
      warnings.push(
        `The hourly reconciliation recovered ${ing.reconcileRecovered} registration(s) the poller had missed: those ` +
          'guests entered the queue late, and the 10-minute overlap did not catch them (ids in the service log at error level).',
      );
    }
  }

  return {
    // 'degraded', never 'error': every warning above describes a service that
    // is still serving. A monitor should page on this differently from a
    // process that is down, and pm2 already covers the second case.
    status: warnings.length === 0 ? 'ok' : 'degraded',
    mode,
    webhookAuth: deps.config.WEBHOOK_HMAC_SECRET ? 'enforced' : 'disabled',
    // OBS-03 reverses the reasoning that used to sit here (Phase 17, D-05).
    // The comment this replaced said an empty NOTIFY_WEBHOOK_URL was "not a
    // warning" because, in its words:
    //
    //   "reporting a deliberate choice as a fault is how a health page teaches people to ignore it"
    //
    // That argument is correct in general. It is still the reason the other
    // configuration choices in this file do not each get a warning of their
    // own, and this block is NOT a precedent for reporting every choice as a
    // fault. It is wrong for this one key because of what the choice does:
    // sendPhotoLink() returns BEFORE enqueueNotification() when the URL is
    // empty, so no notification_record row is ever created, `failed` stays 0
    // forever, and no other surface says that no guest is receiving a photo
    // (audit H9). A deliberate choice with a silent, guest-facing consequence
    // is the one case where being quiet is the failure. The warning is pushed
    // above; this field stays as plain state so a script already reading
    // `photoDelivery` does not break.
    photoDelivery: deps.config.NOTIFY_WEBHOOK_URL ? 'configured' : 'disabled',
    uptimeSeconds: Math.floor((deps.uptimeSeconds ?? (() => process.uptime()))()),
    boothState: deps.store.getBoothState(),
    agentOnline: deps.agent.isAgentOnline(),
    queue,
    notifications,
    ...(ingestionReport ? { ingestion: ingestionReport } : {}),
    booths,
    warnings,
    notices,
  };
}

const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];

export function createHealthRouter(deps: HealthDeps): ReturnType<typeof Router> {
  const router = Router();
  // Union built once at construction, not per request. Concatenation rather
  // than mutation of the config array — this must not widen the list the CMS
  // gate itself reads.
  const allowed = [...LOOPBACK, ...deps.config.CMS_IP_WHITELIST];

  router.get('/health', (req: Request, res: Response) => {
    const ip = clientIp(req);
    // isWhitelisted() treats an empty list as "allow everything" (its
    // development escape hatch). `allowed` can never be empty here — LOOPBACK
    // is a non-empty literal — so that branch is unreachable on this route
    // and an unset CMS_IP_WHITELIST narrows access to loopback rather than
    // opening it to the world.
    if (!isWhitelisted(ip, allowed)) {
      log.warn(`Blocked /health from non-whitelisted IP: ${ip}`);
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    // 200 even when degraded: the report IS the answer, and a non-2xx would
    // make every naive uptime checker treat a stale notification as an
    // outage. Consumers branch on `status`.
    res.json(buildHealthReport(deps));
  });

  return router;
}

/**
 * Declared last, deliberately: interface declarations are hoisted, so this costs
 * nothing at run time, and it keeps the first textual mention of the PHO-06 read
 * after the fail-closed window check, which is the order it runs in.
 */
interface PhotoStreakStore {
  getRecentResolvedPrintPhotoFlags(fromMs: number, toMs: number, limit: number): boolean[];
}
