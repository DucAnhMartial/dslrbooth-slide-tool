import { Router, Request, Response } from 'express';
import { LocalStore } from '../state/localStore';
import logger, { debugRawPayload } from '../logging/logger';
import { checkWebhookAuth } from './webhookAuth';
import { clientIp, isWhitelisted } from '../security/ipAllowlist';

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

  router.post('/on-register', (req: Request, res: Response) => {
    const ip = clientIp(req) || 'unknown';

    if (!isWhitelisted(ip, whitelist)) {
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

    const { id, name, email, phone, mode, qr_token, registered_at, event_code } = req.body ?? {};
    // Multi-event intake: the job goes to the open CMS event linked to this code.
    const etsEventCode = typeof event_code === 'string' && event_code.trim() !== '' ? event_code.trim() : null;

    if (!id || !name) {
      return res.status(400).json({ error: 'id and name are required' });
    }

    // Permanent id-based idempotency check first, preserved exactly as
    // before: an id seen at any point in the past (even outside the dedup
    // window) always echoes its own jobId.
    if (store.isProcessed(id)) {
      // Multi-event: an id stored without a job (202) has no job to echo.
      return res.status(200).json(store.getJob(id) ? { duplicate: true, jobId: id } : { duplicate: true });
    }

    // D-01/D-03 time-windowed dedup by id only. D-02's email/phone fallback is
    // gone (audit 2026-11-29 K13/D8): the VIEW's email is the BUYER's, so two
    // tickets from one order were merged and the second guest never queued.
    // A duplicate returns before any persistence call: re-running
    // upsertRegistration would replace the original row's raw_payload with
    // the new (identical) one, but more importantly it would defeat D-13 if
    // the payloads ever legitimately differed (RESEARCH.md Pitfall 7).
    const now = Date.now();
    const windowStartMs = now - options.dedupWindowMs;
    const existing = store.findDuplicateRegistration({ id, windowStartMs });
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
      ets_event_code: etsEventCode,
    };

    // STO-03 (audit H2): registration, raw_payload, processed_id and queue_job
    // are written in ONE transaction. A throw leaves none of them, so a
    // re-POST is not turned away by the isProcessed() door above. raw_payload
    // is the registration's own data and rides in the same INSERT; D-13
    // (SQLite retention) is unchanged.
    const rawPayload = JSON.stringify(req.body);
    const { eventId } = store.ingestRegistration(
      { ...registration, raw_payload: rawPayload, queued_at: Date.now() },
      { etsEventCode }
    );
    // The additive, gated development-only echo D-16 permits: a log line, so
    // it stays OUTSIDE the transaction. It returns immediately outside
    // NODE_ENV!=='production' + DEBUG=set, so it never fires in production and
    // never reaches the duplicate/403/400 paths.
    debugRawPayload('on-register', rawPayload);

    if (!eventId) {
      // 202 with no jobId, so the sender never assumes a job exists. Id only, no PII.
      logger.warn(`Registration ${id} from ${ip} stored with no job: event_code is missing or not an open linked event`);
      return res.status(202).json({ accepted: true });
    }
    options.onEnqueue?.(id);

    logger.info(`Ingested registration ${id} from ${ip}`);
    return res.status(200).json({ accepted: true, jobId: id });
  });

  return router;
}
