import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';
import type { EnvConfig } from './types.js';

dotenv.config();

type BackupSettings = Pick<EnvConfig, 'BACKUP_DEST_DIR' | 'BACKUP_KEEP_COUNT' | 'BACKUP_SOURCE_PATH'>;

// OPS-04 (phase 14). Factored out of loadConfig() so that scripts/backupDatabase.ts
// can read ONLY these keys. loadConfig() also demands AGENT_WS_TOKEN, the CMS
// hash and a database password; a backup cron that went red because an
// unrelated secret was unset would be a silent loss of the recovery point,
// which is the exact failure this key group exists to prevent.
function readBackupSettings(errors: string[]): BackupSettings {
  // An empty value counts as unset: .env.example ships these keys blank, and
  // an operator who copies the file must get the default, not an empty path.
  const get = (key: string): string | undefined => process.env[key] || undefined;

  let keep = 48;
  const rawKeep = get('BACKUP_KEEP_COUNT');
  if (rawKeep !== undefined) {
    const n = Number.parseInt(rawKeep, 10);
    if (Number.isNaN(n)) {
      errors.push(`BACKUP_KEEP_COUNT must be a number, got "${rawKeep}"`);
    } else if (n < 1) {
      // 0 would make rotation delete the backup it has just written.
      errors.push(`BACKUP_KEEP_COUNT must be at least 1, got "${rawKeep}"`);
    } else {
      keep = n;
    }
  }

  return {
    // The default is the operator's home directory, not a path under the repo
    // and not the old backup directory under ./data. Two reasons, both
    // measured rather than assumed:
    //   (a) a Phase 13 gate counts exactly 23 files in the old directory and
    //       threat T-13-13 relies on it, so one new file there would break
    //       Phase 13 the first time this ran (D-01);
    //   (b) the real destination is the operator's decision. ROADMAP asks for
    //       "another disk or host" and this host has one data filesystem, so a
    //       default can only ever be a stand-in (D-08).
    BACKUP_DEST_DIR: get('BACKUP_DEST_DIR') ?? path.join(os.homedir(), 'mirror-request-backups'),
    // 48 copies at a 15-minute cadence is 12 hours of history. At about 184 KB
    // each that is roughly 8.6 MB on a disk with 8.2 GB free: bounded, not
    // unlimited. The audit (C3) suggested a 5-15 minute cadence in event hours.
    BACKUP_KEEP_COUNT: keep,
    // Defaults to the resolved LOCAL_STORE_PATH. It is a separate key so a
    // later plan can point the script at a copy of the database without
    // editing any code.
    BACKUP_SOURCE_PATH: path.resolve(
      get('BACKUP_SOURCE_PATH') ?? get('LOCAL_STORE_PATH') ?? './data/extension-service.sqlite',
    ),
  };
}

export function loadBackupConfig(): BackupSettings {
  const errors: string[] = [];
  const settings = readBackupSettings(errors);
  if (errors.length > 0) {
    throw new Error(`Configuration errors:\n  - ${errors.join('\n  - ')}`);
  }
  return settings;
}

export function loadConfig(): EnvConfig {
  const errors: string[] = [];
  const get = (key: string): string | undefined => process.env[key];

  const toNum = (key: string, fallback: number): number => {
    const val = get(key);
    if (val === undefined) return fallback;
    const n = Number.parseInt(val, 10);
    if (Number.isNaN(n)) {
      errors.push(`${key} must be a number, got "${val}"`);
      return fallback;
    }
    return n;
  };

  const toBool = (key: string, fallback: boolean): boolean => {
    const val = get(key);
    if (val === undefined) return fallback;
    return val === 'true' || val === '1';
  };

  const toCSV = (key: string, fallback: string[]): string[] => {
    const val = get(key);
    if (!val) return fallback;
    return val.split(',').map(s => s.trim()).filter(Boolean);
  };

  const required = (key: string, placeholder: string): string => {
    const val = get(key);
    if (!val || val === placeholder) {
      errors.push(`${key} must be configured (not placeholder)`);
    }
    return val ?? '';
  };

  required('AGENT_WS_TOKEN', 'replace-with-agent-token');
  required('DB_PASSWORD', 'replace-with-readonly-password');
  // D-14 (phase 8): the single CMS operator account. CMS_PASSWORD_HASH is a
  // salted scrypt digest minted offline by `npm run cms:hash-password` — the
  // service must never be handed a plaintext password, so a placeholder here
  // is a startup error exactly like an unset Agent token. Distinct placeholder
  // strings per key so a half-filled .env names the specific key that is
  // still unset.
  required('CMS_USERNAME', 'replace-with-cms-username');
  required('CMS_PASSWORD_HASH', 'replace-with-cms-password-hash');
  // Delivery is handled by the optional photo webhook. SMTP/Twilio settings
  // remain in the config type for backwards compatibility but are not needed.

  // D-09: "Production requires both controls [HMAC + IP allow-list]; other
  // environments may configure them." Chosen mechanism: NODE_ENV === 'production'
  // drives *mandatory configuration* (fail-fast at startup); runtime enforcement
  // is driven by whether each control is configured (see mirrorReceiver.ts). No
  // separate ENFORCE_WEBHOOK_AUTH-style toggle is added — an explicit toggle
  // would create a supported way to *disable* webhook authentication in
  // production, which is exactly what D-09 forbids. NODE_ENV is already the
  // strictness signal this codebase uses (see the console-transport gate in
  // logging/logger.ts). (RESEARCH.md Open Question 3 / Assumption A3)
  const nodeEnv = get('NODE_ENV') ?? 'development';
  const isProduction = nodeEnv === 'production';
  const webhookSecret = get('WEBHOOK_HMAC_SECRET') ?? '';
  const ipWhitelist = toCSV('PROXY_IP_WHITELIST', ['127.0.0.1']);
  // D-09 (phase 5): deliberately NOT Phase 1's loopback default — the room
  // screen's addresses are entirely site-specific and there is no sensible
  // default, so an unset key defaults to empty (the same development escape
  // hatch PROXY_IP_WHITELIST uses).
  const displayIpWhitelist = toCSV('DISPLAY_IP_WHITELIST', []);
  // D-13 (phase 8): a NEW key, independent of DISPLAY_IP_WHITELIST above
  // (RESEARCH Pitfall 2 — reusing the display list either locks the operator
  // out or exposes the CMS to every address that can reach a TV). Same
  // empty-array dev default and same production fail-fast, because the same
  // reasoning applies: there is no sensible site-independent default, and an
  // unset list in production would silently allow every address.
  const cmsIpWhitelist = toCSV('CMS_IP_WHITELIST', []);
  // PHO-05 (audit M9): the hosts a guest-photo URL may point at, as a
  // comma-separated list matched as "equal to an entry OR a subdomain of one".
  // The fallback is deliberately an EMPTY array: the real value is the booth
  // vendor's domain, and ROADMAP note 2 forbids it living in code — the day
  // the vendor changes domain, a literal here would make every photo fail at
  // the entrance. Empty means "allow any https host" in development/test only
  // (the same escape hatch as security/ipAllowlist.ts), which is safe because
  // an empty list in production is a startup error.
  const photoUrlAllowedHosts = toCSV('PHOTO_URL_ALLOWED_HOSTS', []);

  const backup = readBackupSettings(errors);

  if (isProduction && !webhookSecret) {
    errors.push('WEBHOOK_HMAC_SECRET must be configured in production (D-09)');
  }
  if (isProduction && (ipWhitelist.length === 0 || (ipWhitelist.length === 1 && ipWhitelist[0] === '127.0.0.1'))) {
    errors.push('PROXY_IP_WHITELIST must be configured in production with the real reverse-proxy IPs (D-09)');
  }
  if (isProduction && displayIpWhitelist.length === 0) {
    errors.push('DISPLAY_IP_WHITELIST must be configured in production with the real display-machine addresses (D-09, Assumption A4)');
  }
  if (isProduction && cmsIpWhitelist.length === 0) {
    errors.push('CMS_IP_WHITELIST must be configured in production with the real operator-laptop addresses (D-13) — it is NOT DISPLAY_IP_WHITELIST');
  }
  // PHO-05 / ROADMAP note 2. An empty list must stop the service, not "reject
  // every photo": isPhotoHostAllowed() treats an empty list as the development
  // escape hatch (the same one security/ipAllowlist.ts has), so without this
  // check an unconfigured production would let EVERY host through and the
  // entrance gate would silently not exist.
  if (isProduction && photoUrlAllowedHosts.length === 0) {
    errors.push('PHOTO_URL_ALLOWED_HOSTS must be configured in production with the hostname(s) of the photo-sharing provider in use (PHO-05, ROADMAP note 2) — an empty list makes the gate allow EVERY host, like the empty-whitelist escape hatch in security/ipAllowlist.ts, rather than rejecting every photo');
  }

  if (errors.length > 0) {
    throw new Error(`Configuration errors:\n  - ${errors.join('\n  - ')}`);
  }

  return {
    PORT: toNum('PORT', 3002),
    HOST: get('HOST') ?? '0.0.0.0',
    AGENT_WS_TOKEN: get('AGENT_WS_TOKEN') ?? '',
    PROXY_IP_WHITELIST: ipWhitelist,
    DISPLAY_IP_WHITELIST: displayIpWhitelist,
    CMS_IP_WHITELIST: cmsIpWhitelist,
    CMS_USERNAME: get('CMS_USERNAME') ?? '',
    CMS_PASSWORD_HASH: get('CMS_PASSWORD_HASH') ?? '',
    CMS_SESSION_COOKIE_NAME: get('CMS_SESSION_COOKIE_NAME') ?? 'cms_session',
    // D-15 (phase 8): uploaded assets live OUTSIDE the code directory, so a
    // written file can never land somewhere the process might later execute
    // or serve as source. No production fail-fast for these two, matching
    // VIEW_PROBE_INTERVAL_MS's precedent — both have site-independent
    // defaults that are correct out of the box.
    CMS_UPLOAD_DIR: get('CMS_UPLOAD_DIR') ?? './data/uploads',
    CMS_UPLOAD_MAX_BYTES: toNum('CMS_UPLOAD_MAX_BYTES', 5_242_880),
    PHOTO_URL_ALLOWED_HOSTS: photoUrlAllowedHosts,
    // PHO-03 (audit H7): guest-photo bytes are copied to THIS machine's disk.
    // Same posture as CMS_UPLOAD_DIR above (D-15): the directory lives OUTSIDE
    // the code tree, and none of the four keys has a production fail-fast
    // because every default is correct out of the box.
    PHOTO_STORE_DIR: get('PHOTO_STORE_DIR') ?? './data/photos',
    // 5 MiB, the same number as CMS_UPLOAD_MAX_BYTES. It is an INFERENCE from
    // two measured photos (314 KB in the header of display/imageUrlResolver.ts,
    // 522164 bytes in notifications/resolveImageUrl.ts), not from a
    // distribution: a different layout or resolution could produce a larger
    // legitimate file. That is why it is a key and not a constant, and why a
    // refusal for this reason is logged as `too_large` and nothing else.
    PHOTO_FETCH_MAX_BYTES: toNum('PHOTO_FETCH_MAX_BYTES', 5_242_880),
    // Longer than RESOLVE_TIMEOUT_MS (4 s) on purpose: that bound protects the
    // capture path, and this download is NOT on it (resolveAndStorePhotoImage
    // is fire-and-forget).
    PHOTO_FETCH_TIMEOUT_MS: toNum('PHOTO_FETCH_TIMEOUT_MS', 15_000),
    PHOTO_FETCH_MAX_REDIRECTS: toNum('PHOTO_FETCH_MAX_REDIRECTS', 3),
    DB_HOST: get('DB_HOST') ?? 'localhost',
    // MySQL default port. Was previously 5432 (a Postgres-era leftover) —
    // the poller reads MySQL, not Postgres (RESEARCH.md Pitfall 4).
    DB_PORT: toNum('DB_PORT', 3306),
    DB_NAME: get('DB_NAME') ?? 'photobooth',
    DB_USER: get('DB_USER') ?? 'extension_service_ro',
    DB_PASSWORD: get('DB_PASSWORD') ?? '',
    DB_POLL_INTERVAL_MS: toNum('DB_POLL_INTERVAL_MS', 3000),
    DB_POLL_BATCH_SIZE:  toNum('DB_POLL_BATCH_SIZE', 50),
    SMTP_HOST: get('SMTP_HOST') ?? 'smtp.example.com',
    SMTP_PORT: toNum('SMTP_PORT', 587),
    SMTP_SECURE: toBool('SMTP_SECURE', false),
    SMTP_USER: get('SMTP_USER') ?? 'no-reply@example.com',
    SMTP_PASS: get('SMTP_PASS') ?? '',
    EMAIL_FROM: get('EMAIL_FROM') ?? 'Photo Booth <no-reply@example.com>',
    TWILIO_ACCOUNT_SID: get('TWILIO_ACCOUNT_SID') ?? '',
    TWILIO_AUTH_TOKEN: get('TWILIO_AUTH_TOKEN') ?? '',
    TWILIO_FROM_NUMBER: get('TWILIO_FROM_NUMBER') ?? '+15550000000',
    SESSION_TIMEOUT_MS:       toNum('SESSION_TIMEOUT_MS',  300_000),
    NEXT_GUEST_COUNTDOWN_MS:  toNum('NEXT_GUEST_COUNTDOWN_MS', 7000),
    SESSION_MAX_RETRIES:      toNum('SESSION_MAX_RETRIES', 2),
    // D-02 (phase 7): the measured evidence shows the composite arrived at
    // 07:35:26 and session_end at 07:35:57 — a 31-second real gap between a
    // completed session and its release. 120000ms gives roughly four times
    // that observed headroom before the queue is unblocked on the guest's
    // behalf.
    BOOTH_RELEASE_TIMEOUT_MS: toNum('BOOTH_RELEASE_TIMEOUT_MS', 120_000),
    // D11-06 (phase 11): the retake grace window. 20000ms sits at roughly 1.6x
    // the largest measured retake gap (12.3s, 07-EVIDENCE-dslrbooth-triggers.md
    // §D). Unlike BOOTH_RELEASE_TIMEOUT_MS's sibling PENDING_PRINT_EXPIRY_MS
    // (a D-12 module constant), this key is deliberately a real .env value —
    // D11-06 says explicitly it must be lowerable at the event without a
    // rebuild. Read once at startup; no SIGHUP reload (see types.ts comment).
    RETAKE_GRACE_MS: toNum('RETAKE_GRACE_MS', 20_000),
    // D-04: the cold-start fallback. Below WAIT_ESTIMATE_MIN_SAMPLES real
    // completed sessions the estimator uses WAIT_ESTIMATE_DEFAULT_MS rather
    // than computing a median from one or two sessions. The production
    // database holds exactly 1 usable completed session today (measured), so
    // the default is what production actually serves on day one — that is
    // D-04 working as designed, not a bug.
    WAIT_ESTIMATE_SAMPLE_SIZE: toNum('WAIT_ESTIMATE_SAMPLE_SIZE', 20),
    WAIT_ESTIMATE_MIN_SAMPLES: toNum('WAIT_ESTIMATE_MIN_SAMPLES', 5),
    WAIT_ESTIMATE_DEFAULT_MS:  toNum('WAIT_ESTIMATE_DEFAULT_MS', 180_000),
    HEARTBEAT_TIMEOUT_MS:     toNum('HEARTBEAT_TIMEOUT_MS',  30_000),
    // D-15: default flipped from 3 to 2. D-08 changes the number's meaning
    // from "total attempts" to "retries after the first attempt" — holding
    // this at 3 would silently turn today's 3 real attempts into 4. Together
    // with the semantic flip, behaviour is unchanged (still 3 total
    // attempts), and the value now matches SESSION_MAX_RETRIES's meaning.
    //
    // NOT-03 (phase 17, audit H3): raised again, 2 -> 6 retries and 1000 ->
    // 5000 ms base. The schedule attemptDelivery() derives from them is
    // 5/10/20/40/80/160 seconds, 315 s in all (about five minutes), over 7
    // attempts in total. The old pair gave 1 s + 2 s = 3 s over 3 attempts, which
    // is shorter than a receiver restart: the six notifications that died on
    // 2026-08-13/14 all failed with 'fetch failed' at three attempts inside
    // that window.
    //
    // The MEANING of NOTIFY_MAX_RETRIES is untouched — it is still the number
    // of retries AFTER the first attempt (D-15 above), which is why 6 gives 7
    // attempts and not 6. Only the numbers moved.
    //
    // This does not touch the never-send-twice guarantee, which lives in the
    // SQL predicates of claimNotification()/enqueueNotification() and not here
    // (D-03): lengthening a window cannot widen what a claim will accept.
    //
    // The trade audit H3 names: a guest receives their photo later when the
    // receiver really is down, and in return a short outage no longer kills it.
    // NOTIFY_CLAIM_LEASE_MS below is deliberately unchanged. The lease only has
    // to outlast ONE attempt (two sequential fetches, each bounded by
    // NOTIFY_FETCH_TIMEOUT_MS = 10 s, so 20 s at worst); 60 s does, and is
    // still more than twice that timeout. It does not need to exceed the retry
    // gaps (the last is 160 s): a retry writes its own dueAt when it is saved.
    NOTIFY_MAX_RETRIES:       toNum('NOTIFY_MAX_RETRIES',       6),
    NOTIFY_RETRY_BASE_DELAY_MS: toNum('NOTIFY_RETRY_BASE_DELAY_MS', 5000),
    NOTIFY_FETCH_TIMEOUT_MS: toNum('NOTIFY_FETCH_TIMEOUT_MS', 10_000),
    NOTIFY_SWEEP_INTERVAL_MS: toNum('NOTIFY_SWEEP_INTERVAL_MS', 3_000),
    // Phase 17 declares four keys here that LATER plans of the same phase read;
    // this plan (17-01) only declares them, so that the contract is in one
    // place and a reader who finds a key with no caller can see whose it is
    // before deleting it as dead code. None is required() and none has a
    // production fail-fast, for the reason recorded at STATUS_RATE_LIMIT_*
    // above: each has a working default.
    //
    // NOT-04 (audit M6) — read by 17-02. The most rows ONE sweep may take. It
    // bounds the longest a sweep can run: NOTIFY_SWEEP_LIMIT x
    // NOTIFY_FETCH_TIMEOUT_MS = 5 x 10 s = 50 s, against 200 s for the 20 rows
    // a sweep can hold today. Audit M6 suggests 5-10.
    NOTIFY_SWEEP_LIMIT: toNum('NOTIFY_SWEEP_LIMIT', 5),
    NOTIFY_CLAIM_LEASE_MS: toNum('NOTIFY_CLAIM_LEASE_MS', 60_000),
    // PHO-04 (audit H8): the re-resolve sweep for event_photo rows whose first
    // image resolution lost its 4 s race. None is required() and none has a
    // production fail-fast, for the reason recorded at the NOTIFY_SWEEP_* keys
    // above: each has a working default, and two of them being set against each
    // other is handled at run time (the sweep turns itself OFF with one warning
    // rather than failing the boot of a service whose guests are in the room).
    //
    // ALL FOUR DEFAULTS ARE INFERRED, NOT MEASURED. 30 s is the audit's own
    // suggestion; 5 rows is NOTIFY_SWEEP_LIMIT's number; the 10 s minimum age is
    // RESOLVE_TIMEOUT_MS (4 s) plus a margin, so the sweep does not pick up a
    // row whose first resolution is still in flight; the 2 h lookback is so a
    // NULL left by an old event is not retried for ever. There is no
    // measurement of how often image_url is NULL on a real booth: the only
    // sample is 0 of 23 rows (15-RESEARCH.md). Hence four keys, tunable without
    // a release.
    PHOTO_SWEEP_INTERVAL_MS: toNum('PHOTO_SWEEP_INTERVAL_MS', 30_000),
    PHOTO_SWEEP_LIMIT: toNum('PHOTO_SWEEP_LIMIT', 5),
    PHOTO_SWEEP_MIN_AGE_MS: toNum('PHOTO_SWEEP_MIN_AGE_MS', 10_000),
    PHOTO_SWEEP_LOOKBACK_MS: toNum('PHOTO_SWEEP_LOOKBACK_MS', 7_200_000),
    // D-09 (phase 6): no production fail-fast check and no enable/disable
    // toggle, deliberately — see the comment beside this key in types.ts.
    VIEW_PROBE_INTERVAL_MS: toNum('VIEW_PROBE_INTERVAL_MS', 60_000),
    // D-10 (phase 6): no production fail-fast check, deliberately — these
    // three have site-independent defaults that are correct out of the box.
    // 30 requests / 60s per client address turns a 2^40 id-guessing search
    // from theoretically feasible into roughly 2^40 / 30 minutes from a
    // single address, while a guest polling their own status page every few
    // seconds stays far under 30/minute.
    STATUS_RATE_LIMIT_WINDOW_MS: toNum('STATUS_RATE_LIMIT_WINDOW_MS', 60_000),
    STATUS_RATE_LIMIT_MAX: toNum('STATUS_RATE_LIMIT_MAX', 30),
    STATUS_RATE_LIMIT_MAX_KEYS: toNum('STATUS_RATE_LIMIT_MAX_KEYS', 10_000),
    // Phase 8 code review, WR-01. Same three-key shape as STATUS_RATE_LIMIT_*
    // above, deliberately — a second pattern for the same kind of knob is how
    // a codebase ends up with two ways to configure one idea.
    //
    // 10 attempts per 15 minutes per source address. An operator who has
    // fumbled the password ten times in a quarter of an hour is not going to
    // succeed on the eleventh, and the wait is short enough to sit out; an
    // attacker inside a whitelisted venue subnet is reduced from unlimited
    // online guesses to roughly 960 a day from one address.
    //
    // No production fail-fast check: these have site-independent defaults
    // that are correct out of the box, matching the reasoning recorded for
    // STATUS_RATE_LIMIT_* directly above.
    CMS_LOGIN_RATE_LIMIT_WINDOW_MS: toNum('CMS_LOGIN_RATE_LIMIT_WINDOW_MS', 900_000),
    CMS_LOGIN_RATE_LIMIT_MAX: toNum('CMS_LOGIN_RATE_LIMIT_MAX', 10),
    CMS_LOGIN_RATE_LIMIT_MAX_KEYS: toNum('CMS_LOGIN_RATE_LIMIT_MAX_KEYS', 1_000),
    NOTIFY_WEBHOOK_URL: get('NOTIFY_WEBHOOK_URL') ?? '',
    // NOT-05 — read by 17-03. Where SYSTEM alerts (the view probe's
    // ER_VIEW_INVALID / ER_NO_SUCH_USER) go. Empty means they go nowhere.
    // There is deliberately NO fallback to NOTIFY_WEBHOOK_URL: that URL is the
    // guest-photo receiver, and a fallback would be exactly the shared channel
    // NOT-05 exists to separate — a guest's photo link must never travel on the
    // alert channel, nor an alert on the photo channel (D-07).
    ALERT_WEBHOOK_URL: get('ALERT_WEBHOOK_URL') ?? '',
    // OBS-01/OBS-02 — read by 17-04. The UPPER bound of the reconciliation
    // window: a job that completed less than this long ago is not yet expected
    // to have a notification row. 5 minutes is longer than every asynchronous
    // hop in the chain (audit H9), so a job that completed milliseconds ago
    // does not raise a false alarm.
    HEALTH_RECONCILE_GRACE_MS: toNum('HEALTH_RECONCILE_GRACE_MS', 300_000),
    // OBS-01/OBS-02 — read by 17-04. The LOWER bound: jobs that completed
    // longer ago than this are not examined. The database holds 33 completed
    // jobs from before any of this with no notification row at all; an
    // unbounded look-back would pin /health at 'degraded' forever, and a health
    // page that is always red teaches people to ignore it — the very thing the
    // header of ops/healthRoute.ts is written to avoid (D-06). Default 24 h.
    HEALTH_RECONCILE_LOOKBACK_MS: toNum('HEALTH_RECONCILE_LOOKBACK_MS', 86_400_000),
    // PHO-06 (audit H10): the number of CONSECUTIVE resolved print slots that have
    // a composite but no photo link before /health raises the upload-streak
    // warning. No required() and no production fail-fast, for the reason given at
    // the HEALTH_RECONCILE_* keys above: it has a working default, and a window
    // that makes the check meaningless is reported at run time, not at boot.
    //
    // 3 IS INFERRED, NOT MEASURED. It comes from the REFERENCE's H10 proposal and
    // from the wording of ROADMAP SC5. The longest run of consecutive NULLs in
    // the existing data (rows that carry approved_by) is 1, so this threshold does
    // not fire on that history, and there is no evidence about its false-alarm
    // rate. Hence a key: it can be tuned at an event without a release.
    PHOTO_STREAK_THRESHOLD: toNum('PHOTO_STREAK_THRESHOLD', 3),
    LOCAL_STORE_PATH: get('LOCAL_STORE_PATH') ?? './data/extension-service.sqlite',
    // OPS-04 (phase 14). No required() and no production fail-fast, matching
    // CMS_UPLOAD_DIR: each has a working default, and only the backup script
    // reads them.
    ...backup,
    LOG_LEVEL: get('LOG_LEVEL') ?? 'info',
    WEBHOOK_HMAC_SECRET: webhookSecret,
    WEBHOOK_TIMESTAMP_SKEW_MS: toNum('WEBHOOK_TIMESTAMP_SKEW_MS', 300_000),
    REGISTRATION_DEDUP_WINDOW_MS: toNum('REGISTRATION_DEDUP_WINDOW_MS', 300_000),
  };
}

let cached: EnvConfig | null = null;
export function getConfig(): EnvConfig {
  if (!cached) {
    cached = loadConfig();
  }
  return cached;
}
