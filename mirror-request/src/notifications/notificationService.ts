import { createHmac, randomUUID } from 'crypto';
import { getStore, type LocalStore } from '../state/localStore';
import { buildCanonicalString } from '../ingestion/webhookAuth';
import { getConfig } from '../config';
import { labelLogger } from '../logging/logger';
import { resolveDirectImageUrl } from '../display/imageUrlResolver';

const config = getConfig();

const DIRECT_IMAGE_PATH = /\.(jpe?g|png|gif|webp|avif|bmp)$/i;

function pathnameOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
}

// Exported so tests can spy on the exact instance this module logs through,
// matching queueService.ts's queueLogger convention.
export const notifyLogger = labelLogger('notify');

export class NotificationService {
  private maxRetries: number;
  private store: LocalStore;
  private webhookUrl: string;
  private fetchTimeoutMs: number;
  private sweepIntervalMs: number;
  private claimLeaseMs: number;
  private baseDelayMs: number;
  private sweepLimit: number;
  private webhookSecret: string;
  private timer: NodeJS.Timeout | null = null;
  private sweeping = false;

  constructor(
    maxRetries = config.NOTIFY_MAX_RETRIES,
    storeOrWebhook: LocalStore | string = getStore(),
    webhookUrl = config.NOTIFY_WEBHOOK_URL,
    opts: {
      fetchTimeoutMs?: number;
      sweepIntervalMs?: number;
      claimLeaseMs?: number;
      baseDelayMs?: number;
      sweepLimit?: number;
      webhookSecret?: string;
    } = {},
  ) {
    this.webhookSecret = opts.webhookSecret ?? config.NOTIFY_WEBHOOK_SECRET;
    this.maxRetries = maxRetries;
    this.store = typeof storeOrWebhook === 'string' ? getStore() : storeOrWebhook;
    this.webhookUrl = typeof storeOrWebhook === 'string' ? storeOrWebhook : webhookUrl;
    this.fetchTimeoutMs = opts.fetchTimeoutMs ?? config.NOTIFY_FETCH_TIMEOUT_MS;
    this.sweepIntervalMs = opts.sweepIntervalMs ?? config.NOTIFY_SWEEP_INTERVAL_MS;
    this.baseDelayMs = opts.baseDelayMs ?? config.NOTIFY_RETRY_BASE_DELAY_MS;
    // NOT-04: rows taken per sweep. One sweep is at most sweepLimit x
    // fetchTimeoutMs; the store clamps a nonsensical value to 1.
    this.sweepLimit = opts.sweepLimit ?? config.NOTIFY_SWEEP_LIMIT;
    // Clamp the effective claim lease to at least twice the effective fetch
    // timeout so a misconfiguration can never expire a lease under a live
    // in-flight request.
    const requestedLeaseMs = opts.claimLeaseMs ?? config.NOTIFY_CLAIM_LEASE_MS;
    this.claimLeaseMs = Math.max(requestedLeaseMs, this.fetchTimeoutMs * 2);
  }

  async sendPhotoLink(jobId: string, photoUrl: string): Promise<void> {
    const recordWithRegistration = this.store.getJobRegistration(jobId);
    if (!recordWithRegistration) {
      notifyLogger.warn(`Notification: job ${jobId} not found`);
      return;
    }
    if (!photoUrl) {
      notifyLogger.warn(`Notification: no photo URL for ${jobId}`);
      return;
    }
    if (!this.webhookUrl) {
      notifyLogger.warn(`Notification: NOTIFY_WEBHOOK_URL is not configured; skipping ${jobId}`);
      return;
    }

    // D-06: this method only enqueues — it performs no network I/O of its
    // own. Nothing about the outcome depends on this stack frame staying
    // alive, which is what makes queueService.ts's un-awaited call site
    // correct as written; do not modify queueService.ts in this plan.
    this.store.enqueueNotification({ jobId, photoUrl, dueAt: Date.now() });
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.sweep();
    }, this.sweepIntervalMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  // D-05's never-deliver-twice guarantee lives in claimNotification()'s SQL
  // predicate — specifically in 'delivered' and 'failed' being absent from
  // its `status IN (...)` list — not in the `sweeping` flag below, which is
  // only defence in depth against this instance's own interval re-entrancy.
  // Widening that `IN` list, or moving the claim call to after the first
  // `await` in the loop below, would each reintroduce double delivery with
  // no test-visible syntax error.
  async sweep(): Promise<void> {
    // Defence in depth against interval re-entrancy — this flag is
    // explicitly NOT the mechanism that makes D-05 hold; the claim
    // predicate in LocalStore.claimNotification() is.
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const now = Date.now();
      const due = this.store.getDueNotifications(now, this.sweepLimit);
      for (const row of due) {
        const claimed = this.store.claimNotification(row.jobId, now, now + this.claimLeaseMs);
        if (!claimed) {
          // Expected structural no-op under a single-process sweeper
          // (RESEARCH.md Pitfall 2) — not an anomaly, so no log line.
          continue;
        }
        try {
          await this.attemptDelivery(row);
        } catch (err) {
          // D-10: attemptDelivery() already catches everything the fetch
          // itself can throw — this outer guard is for whatever it can
          // still raise from outside that inner block (a store method
          // throwing, a malformed registration row, a future edit adding a
          // call above the try). One bad row must never crash the process
          // or stop the next row's delivery.
          const reason = err instanceof Error ? err.message : String(err);
          notifyLogger.warn(`Notification sweep: unexpected error on job ${row.jobId}, continuing: ${reason}`);
        }
      }
    } finally {
      this.sweeping = false;
    }
  }

  private async attemptDelivery(row: { jobId: string; photoUrl: string; attempts: number }): Promise<void> {
    const nextAttempt = row.attempts + 1;
    const recordWithRegistration = this.store.getJobRegistration(row.jobId);
    if (!recordWithRegistration) {
      // A row whose guest no longer exists can never succeed — retrying it
      // forever would be dishonest.
      this.store.saveNotification({
        jobId: row.jobId,
        status: 'failed',
        attempts: nextAttempt,
        lastError: 'registration not found',
      });
      return;
    }

    const { registration } = recordWithRegistration;
    try {
      // dslrBooth reports the photo's SHARE PAGE, not the photo. The receiver
      // renders this value with `<img src>`, so an unresolved share URL is a
      // broken image for every guest — measured live 2026-08-12. Resolved here,
      // at delivery time rather than at enqueue time, so a transient outage at
      // the share host is retried by this same sweeper instead of being baked
      // into the stored record; the record keeps the booth's own URL, which is
      // the honest account of what the booth said. Same resolver (and SSRF
      // guard) as the room screen; a URL that already names an image file
      // needs no network call, and a failure sends the booth's own URL.
      let photoUrl = row.photoUrl;
      if (!DIRECT_IMAGE_PATH.test(pathnameOf(photoUrl))) {
        const direct = await resolveDirectImageUrl(photoUrl, { timeoutMs: this.fetchTimeoutMs });
        if (direct) photoUrl = direct;
        else notifyLogger.warn(`Image resolve for ${row.jobId} failed; sending the booth's own URL`);
      }

      // Exactly the five keys the slideshow needs: the receiver performs no
      // lookup of any kind, so everything it will display must be in this
      // body (D-01). No contact details are sent (D-02, D-03) — see
      // OPS-RUNBOOK.md §8 for the full payload contract and rationale.
      const payload = {
        jobId: row.jobId,
        guestName: registration.name,
        photoUrl,
        timestamp: new Date().toISOString(),
        mode: registration.mode,
      };
      const body = JSON.stringify(payload);
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (this.webhookSecret) {
        // K12: same scheme /on-register verifies, so the receiver can reuse it.
        const timestamp = String(Date.now());
        const webhookId = randomUUID();
        headers['X-Webhook-Timestamp'] = timestamp;
        headers['X-Webhook-Id'] = webhookId;
        headers['X-Webhook-Signature'] = createHmac('sha256', this.webhookSecret)
          .update(buildCanonicalString(timestamp, webhookId, Buffer.from(body)))
          .digest('hex');
      }
      const response = await fetch(this.webhookUrl, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(this.fetchTimeoutMs),
      });
      if (!response.ok) throw new Error(`Webhook returned HTTP ${response.status}`);
      this.store.saveNotification({ jobId: row.jobId, status: 'delivered', attempts: nextAttempt });
      notifyLogger.info(`Notification sent for ${row.jobId} (attempt ${nextAttempt})`);
    } catch (err) {
      const reason = this.classifyError(err);
      // D-08 (corrected under D-15): strictly `<`, not `<=`. With the
      // shipped default maxRetries=2: attempt 1 fails and 1 < 3 retries;
      // attempt 2 fails and 2 < 3 retries; attempt 3 fails and 3 < 3 is
      // false, so it goes terminal — exactly 3 total delivery attempts.
      // `<=` here would yield 4: exhaustion must happen ON the attempt
      // where nextAttempt == 1 + maxRetries, not one attempt later.
      // In words: the configured number is retries *after* the first
      // attempt, so the shipped default of 2 yields 3 total attempts —
      // identical in count to this service's pre-phase behaviour, and
      // identical in both meaning and value to SESSION_MAX_RETRIES (D-15).
      if (nextAttempt < 1 + this.maxRetries) {
        // A retry that will be attempted again is not yet an operator
        // problem — no error-level log here. Logging one per attempt would
        // make the error-line count a function of the retry budget instead
        // of a count of guests who never got their photo.
        this.store.saveNotification({
          jobId: row.jobId,
          status: 'retrying',
          attempts: nextAttempt,
          lastError: reason,
          dueAt: Date.now() + this.baseDelayMs * 2 ** (nextAttempt - 1),
        });
      } else {
        // D-09: terminal state written first, then exactly one log line,
        // never a throw — the same order queueService.ts's handleStall()
        // uses for stall_reason. This is the only operator-visible signal
        // that this guest never got their photo; grepping for it must
        // yield exactly one line per permanently-failed delivery.
        this.store.saveNotification({
          jobId: row.jobId,
          status: 'failed',
          attempts: nextAttempt,
          lastError: reason,
        });
        notifyLogger.error(`Notification permanently failed for job ${row.jobId} after ${nextAttempt} attempts: ${reason}`);
      }
    }
  }

  // D-07: the distinction between 'timeout' and any other reason is what
  // tells an operator apart a receiver that is hung from one that is
  // absent — both surface as "delivery failed", but only a 'timeout'
  // means the process on the far side (e.g. web-slide on port 3001) is
  // alive and stuck rather than unreachable. Confirmed against a real
  // never-responding http.Server (test/notification-fetch-timeout.test.ts
  // test 1): the deadline set above rejects fetch with an Error whose
  // name is 'TimeoutError', matching RESEARCH.md Assumption A4.
  private classifyError(err: unknown): string {
    if (err instanceof Error && err.name === 'TimeoutError') return 'timeout';
    if (err instanceof Error) return err.message;
    return String(err);
  }
}

export function createNotificationService(): NotificationService {
  return new NotificationService();
}
