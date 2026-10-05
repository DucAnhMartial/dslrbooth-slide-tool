import { Router, Request, Response } from 'express';
import { LocalStore } from '../state/localStore';
import logger, { debugRawPayload } from '../logging/logger';
import { checkWebhookAuth } from './webhookAuth';

export interface MirrorReceiverOptions {
  hmacSecret: string;
  timestampSkewMs: number;
  dedupWindowMs: number;
  onEnqueue?: (jobId: string) => void;
}

export function createMirrorReceiver(store: LocalStore, whitelist: string[], options: MirrorReceiverOptions): ReturnType<typeof Router> {
  const router = Router();

  if (!options.hmacSecret) {
    logger.warn('Webhook signature verification disabled: no HMAC secret configured');
  }

  /**
   * The single source of the peer address, used by both `isWhitelisted` and
   * the handler's logged `ip`, so the value that is checked and the value
   * that is logged can never diverge.
   *
   * No Express application-level `trust proxy` setting is enabled anywhere
   * in this service (see `src/index.ts`). Without it, `req.ip` resolves to
   * the direct TCP peer — the reverse proxy itself — which is exactly what
   * `PROXY_IP_WHITELIST` is meant to match. Enabling `trust proxy` unscoped
   * would make Express read `X-Forwarded-For` for `req.ip`, letting any
   * client forge that header and impersonate an allow-listed address,
   * defeating AUTH-02 (T-01-10). If the deployment topology ever gains
   * another hop, scope `trust proxy` to that specific hop's address —
   * never to `true` or a blanket value — and re-verify this reasoning.
   */
  function clientIp(req: Request): string {
    return (req.ip || req.socket.remoteAddress || '').split(',')[0].trim();
  }

  function isWhitelisted(req: Request): boolean {
    // Development escape hatch only: an empty whitelist allows every
    // request. 01-01 task 2's production-strict loadConfig() validation
    // rejects both an empty PROXY_IP_WHITELIST and the bare ['127.0.0.1']
    // default when NODE_ENV=production, making this branch unreachable
    // in production.
    if (whitelist.length === 0) return true;
    const ip = clientIp(req);
    return whitelist.some((allowed) => {
      if (allowed.endsWith('.*')) {
        const prefix = allowed.slice(0, -2);
        return ip.startsWith(prefix);
      }
      return ip === allowed;
    });
  }

  router.post('/on-register', (req: Request, res: Response) => {
    const ip = clientIp(req) || 'unknown';

    if (!isWhitelisted(req)) {
      logger.warn(`Blocked /on-register from non-whitelisted IP: ${ip}`);
      return res.status(403).json({ error: 'Forbidden' });
    }

    if (options.hmacSecret) {
      const authenticated = checkWebhookAuth(req, store, {
        secret: options.hmacSecret,
        skewMs: options.timestampSkewMs,
      });

      if (!authenticated) {
        logger.warn(`Blocked /on-register: webhook authentication failed from ${ip}`);
        return res.status(403).json({ error: 'Forbidden' });
      }
    }

    const { id, name, email, phone, mode, qr_token, registered_at } = req.body ?? {};

    if (!id || !name) {
      return res.status(400).json({ error: 'id and name are required' });
    }

    // Permanent id-based idempotency check first, preserved exactly as
    // before: an id seen at any point in the past (even outside the dedup
    // window) always echoes its own jobId.
    if (store.isProcessed(id)) {
      return res.status(200).json({ duplicate: true, jobId: id });
    }

    // D-01/D-02/D-03 time-windowed dedup ladder: id match first, then a
    // non-empty email/phone fallback, both bounded by the configured window.
    // "id is absent" in D-02 is read as "an id MATCH is absent" (see 01-04-PLAN.md,
    // "Resolution of RESEARCH.md Open Question 2") — id remains a required
    // field, the fallback catches a resubmission that arrives with a freshly
    // minted id. A duplicate returns before any persistence call: re-running
    // upsertRegistration would replace the original row's raw_payload with
    // the new (identical) one, but more importantly it would defeat D-13 if
    // the payloads ever legitimately differed (RESEARCH.md Pitfall 7).
    const now = Date.now();
    const windowStartMs = now - options.dedupWindowMs;
    const existing = store.findDuplicateRegistration({
      id,
      email: email ?? '',
      phone: phone ?? '',
      windowStartMs,
    });
    if (existing) {
      logger.info(`Duplicate registration ${id} within dedup window, returning original job ${existing.id}`);
      return res.status(200).json({ duplicate: true, jobId: existing.id });
    }

    const registration = {
      id,
      name,
      email: email ?? '',
      phone: phone ?? '',
      mode: mode ?? 'standard',
      qr_token: qr_token ?? null,
      registered_at: registered_at ?? new Date().toISOString(),
      received_at: now,
    };

    // STO-03 (audit H2): registration, raw_payload, processed_id and queue_job
    // are written in ONE transaction. A throw leaves none of them, so a
    // re-POST is not turned away by the isProcessed() door above. raw_payload
    // is the registration's own data and rides in the same INSERT; D-13
    // (SQLite retention) is unchanged.
    const rawPayload = JSON.stringify(req.body);
    store.ingestRegistration({ ...registration, raw_payload: rawPayload, queued_at: Date.now() });
    // The additive, gated development-only echo D-16 permits: a log line, so
    // it stays OUTSIDE the transaction. It returns immediately outside
    // NODE_ENV!=='production' + DEBUG=set, so it never fires in production and
    // never reaches the duplicate/403/400 paths.
    debugRawPayload('on-register', rawPayload);
    options.onEnqueue?.(id);

    logger.info(`Ingested registration ${id} from ${ip}`);
    return res.status(200).json({ accepted: true, jobId: id });
  });

  return router;
}
