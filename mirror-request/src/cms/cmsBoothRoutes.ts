import { Router, Request, Response } from 'express';
import { labelLogger } from '../logging/logger';
import type { AgentChannel } from '../agent/agentServer';
import type { BoothRuntime } from '../booth/boothRuntime';
import type { LocalStore } from '../state/localStore';
import {
  renderCmsBoothPage,
  renderCmsBoothListPage,
  BOOTH_NAME_INVALID,
  BOOTH_EVENT_TAKEN,
  BOOTH_RELEASE_SUCCESS,
  BOOTH_RELEASE_INVALID,
  BOOTH_RELEASE_WRONG_JOB,
  BOOTH_RELEASE_ALREADY_FINISHED,
} from './cmsBoothPages';

const log = labelLogger('cms');

/**
 * D11-08's narrow interface — the first CMS interface in this codebase that
 * can reach a queue MUTATION. `cmsEventRoutes.ts`'s own header states what
 * every existing CMS interface deliberately excludes (no queue mutation, no
 * booth-state method); this one is narrower still, on purpose: one read, one
 * write, both on `QueueService`, and no store handle at all. Anything
 * reachable across this interface is reachable by an authenticated operator;
 * anything absent is structurally unreachable — a CMS route cannot write
 * `booth_state` or `pending_print` directly because it was never handed a
 * way to.
 */
export interface CmsBoothLink {
  /**
   * The current stall — the guest at the booth and how long they have been
   * there — or nothing at all when there is no guest to show (IDLE, or the
   * booth is bound but the guest has not yet started their own session).
   */
  getBoothStallInfo(): { jobId: string; guestName: string; waitingSinceMs: number } | null;
  /**
   * Finalizes `jobId` through the operator door (D11-05 door 3) if — and
   * only if — it is still the job that owns the booth. `'wrong_job'` and
   * `'already_finished'` are both races between the page render and the
   * click; neither mutates anything.
   */
  releaseForOperator(jobId: string): 'released' | 'wrong_job' | 'already_finished';
}

/**
 * The registry calls the booth page needs. `forBooth` is used only for the
 * booth's own state and agent_config; nothing here reaches a queue row.
 */
export type CmsBoothStore = Pick<
  LocalStore,
  'createBooth' | 'rotateBoothToken' | 'attachBooth' | 'listBooths' | 'forBooth' | 'listEvents'
>;

export interface CmsBoothAgents {
  channel(boothId: string): Pick<AgentChannel, 'isAgentOnline' | 'disconnect'>;
}

const NAME_MAX = 100;

/**
 * The CMS booth surface (multi-event §5.2, D11-08, BTH-01, BTH-02).
 *
 * Mounted by `createCmsRouter` after `requireSession()`, exactly like
 * `createCmsAgentRoutes` beside it — nothing here re-checks authentication or
 * the CMS IP allow-list, and nothing here adds a CSRF token: the session
 * cookie's `SameSite=Lax` attribute is the recorded CSRF control for every
 * mutating CMS route (`cmsAuth.ts`), and these routes inherit it.
 *
 * A booth's connect code is returned in the create/rotate response and
 * nowhere else: only its hash is stored, and it is never logged.
 */
export function createCmsBoothRoutes(
  store: CmsBoothStore,
  agents: CmsBoothAgents,
  runtime: BoothRuntime,
): ReturnType<typeof Router> {
  const router = Router();
  const booth = (id: string) => store.listBooths().find((b) => b.id === id);
  const entryOf = (id: string) => runtime.all().find((e) => e.boothId === id);
  // D11-08's narrow interface, per booth: only that booth's own runtime queue.
  const linkOf = (id: string): CmsBoothLink | undefined => entryOf(id)?.queue;

  router.get('/booths', (_req: Request, res: Response) => {
    const booths = store.listBooths().map((b) => {
      const entry = entryOf(b.id);
      return {
        id: b.id,
        name: b.name,
        eventId: b.eventId,
        online: agents.channel(b.id).isAgentOnline(),
        state: (entry?.store ?? store.forBooth(b.id, b.eventId)).getBoothState(),
        queued: entry?.queue.getQueueLength() ?? 0,
        fault: entry?.queue.getBoothFault()?.reason ?? null,
      };
    });
    const events = store.listEvents().map((e) => ({ id: e.id, name: e.name }));
    res.type('html').send(renderCmsBoothListPage({ booths, events }));
  });

  router.post('/api/booths', (req: Request, res: Response) => {
    const name = ((req.body ?? {}) as Record<string, unknown>).name;
    if (typeof name !== 'string' || name.trim() === '' || name.trim().length > NAME_MAX) {
      res.status(400).json({ error: BOOTH_NAME_INVALID });
      return;
    }
    const created = store.createBooth(name.trim());
    log.info(`Created booth ${created.id}`);
    res.status(201).json(created);
  });

  router.post('/api/booths/:boothId/rotate', (req: Request, res: Response) => {
    const { boothId } = req.params;
    if (!booth(boothId)) {
      res.status(404).json({ error: 'Booth not found' });
      return;
    }
    const token = store.rotateBoothToken(boothId);
    // An Agent still on the old code (possibly a leaked one) would otherwise keep the booth
    // and, with its fresh heartbeat, lock the real Agent out.
    agents.channel(boothId).disconnect(4001);
    log.info(`Rotated the connect code of booth ${boothId}`);
    res.status(200).json({ id: boothId, token });
  });

  router.post('/api/booths/:boothId/attach', (req: Request, res: Response) => {
    const { boothId } = req.params;
    const eventId = ((req.body ?? {}) as Record<string, unknown>).eventId;
    if (!booth(boothId)) {
      res.status(404).json({ error: 'Booth not found' });
      return;
    }
    if (eventId !== null && (typeof eventId !== 'string' || !store.listEvents().some((e) => e.id === eventId))) {
      res.status(400).json({ error: BOOTH_RELEASE_INVALID });
      return;
    }
    try {
      store.attachBooth(boothId, eventId);
    } catch {
      // The booth exists (checked above), so the only refusal left is event_id UNIQUE.
      res.status(409).json({ error: BOOTH_EVENT_TAKEN });
      return;
    }
    // A busy booth leaving its event drains inside the runtime; nothing to do here.
    runtime.refresh();
    log.info(`Booth ${boothId} ${eventId ? `attached to event ${eventId}` : 'detached'}`);
    res.status(200).json({ id: boothId, eventId });
  });

  router.get('/booths/:boothId/release', (req: Request, res: Response) => {
    const b = booth(req.params.boothId);
    if (!b) {
      res.status(404).type('text').send('Booth not found');
      return;
    }
    res.type('html').send(renderCmsBoothPage(linkOf(b.id)?.getBoothStallInfo() ?? null, { id: b.id, name: b.name }));
  });

  /**
   * All-or-nothing, following `validateAgentConfigSubmission`'s rule: exactly
   * one expected field (`jobId`, a non-empty string), and any additional key
   * refuses the WHOLE request rather than being silently dropped — silently
   * ignoring an unexpected field is how an allow-list rots.
   */
  router.post('/api/booths/:boothId/release', (req: Request, res: Response) => {
    const raw = (req.body ?? {}) as Record<string, unknown>;
    const keys = Object.keys(raw);
    const jobId = raw.jobId;

    if (keys.length !== 1 || keys[0] !== 'jobId' || typeof jobId !== 'string' || jobId.trim() === '') {
      log.warn('Refused booth release: body did not carry exactly one non-empty jobId field');
      res.status(400).json({ error: BOOTH_RELEASE_INVALID });
      return;
    }

    // Only this booth's own queue: another booth's job reads as wrong_job here.
    const link = linkOf(req.params.boothId);
    if (!link) {
      res.status(404).json({ error: 'Booth not found' });
      return;
    }
    const outcome = link.releaseForOperator(jobId);

    if (outcome === 'wrong_job') {
      res.status(409).json({ error: BOOTH_RELEASE_WRONG_JOB });
      return;
    }

    if (outcome === 'already_finished') {
      res.status(409).json({ error: BOOTH_RELEASE_ALREADY_FINISHED });
      return;
    }

    res.status(200).json({ released: true, message: BOOTH_RELEASE_SUCCESS });
  });

  return router;
}
