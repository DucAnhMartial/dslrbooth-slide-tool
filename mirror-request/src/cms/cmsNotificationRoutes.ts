import { Router, Request, Response } from 'express';
import { labelLogger } from '../logging/logger';
import {
  FAILED_NOTIFICATIONS_LIMIT,
  renderCmsNotificationsPage,
  renderCmsResendConfirmPage,
  type FailedNotificationRow,
} from './cmsNotificationPages';

/**
 * Exported so a test can spy on exactly the line this surface emits, the way
 * `cmsPhotoLogger` is. The label is shared with the rest of the CMS: an
 * operator greps `[cms]`, not a per-file label.
 */
export const cmsNotificationLogger = labelLogger('cms');

/**
 * The narrowest view of `LocalStore` this surface needs.
 *
 * Note what is absent: `saveNotification` is not here, and neither is
 * `enqueueNotification`, `claimNotification` or any method that sends. The CMS
 * can list the rows that have permanently failed and, on one confirmed
 * operator action, hand ONE of them back to the sweeper. It cannot write an
 * arbitrary notification row, cannot create one, and cannot deliver anything
 * (D-09).
 *
 * `listFailedNotifications` returns a boolean `hasPhotoUrl` and never the URL
 * itself: a share link is a bearer credential for one guest's photograph and
 * this surface does not need it. `getJobRegistration` is here only for the
 * guest's NAME on the confirmation page; only `registration.name` is read.
 */
export interface CmsNotificationStore {
  listFailedNotifications(limit: number): FailedNotificationRow[];
  requeueFailedNotification(jobId: string): boolean;
  getJobRegistration(jobId: string): { registration: { name: string } } | undefined;
}

/**
 * The CMS resend door (CMS-08, D-08, D-09).
 *
 * Mounted by `createCmsRouter` AFTER `requireSession()`, so nothing here
 * re-checks authentication — the ordering in the parent router is the control,
 * exactly as it is for the event, Agent, booth and photo routes. The IP layer
 * sits in front of that router in `index.ts`.
 *
 * `opts.now` exists so a test can pin the clock the photo-age notice reads; the
 * router mounts this with the store alone and gets the real clock.
 */
export function createCmsNotificationRoutes(
  store: CmsNotificationStore,
  opts: { now?: () => number } = {},
): ReturnType<typeof Router> {
  const router = Router();
  const now = opts.now ?? Date.now;

  /** The failed row for `jobId`, from the same bounded list the page shows. */
  function findFailed(jobId: string): FailedNotificationRow | undefined {
    if (!jobId) return undefined;
    return store.listFailedNotifications(FAILED_NOTIFICATIONS_LIMIT).find((row) => row.jobId === jobId);
  }

  router.get('/notifications', (_req: Request, res: Response) => {
    res.type('html').send(
      renderCmsNotificationsPage({ rows: store.listFailedNotifications(FAILED_NOTIFICATIONS_LIMIT) }),
    );
  });

  /**
   * The confirmation view. A GET, and it changes nothing — the operator has to
   * arrive here and read WHO will receive the photograph, how old it is, and
   * what happens to the attempt count, before the one write below is reachable
   * from this page.
   */
  router.get('/notifications/resend', (req: Request, res: Response) => {
    const jobId = typeof req.query.job === 'string' ? req.query.job : '';
    const row = findFailed(jobId);
    if (!row) {
      res.status(404).json({ error: 'No failed notification for this job' });
      return;
    }
    if (!row.hasPhotoUrl) {
      // Listed, but not resendable. A page with a button that cannot work is
      // worse than no page, and the list already says why.
      res.status(409).json({ error: 'This notification has no photo URL and cannot be resent' });
      return;
    }
    res.type('html').send(
      renderCmsResendConfirmPage({
        row,
        guestName: store.getJobRegistration(jobId)?.registration.name,
        now: now(),
      }),
    );
  });

  /**
   * Re-arms ONE failed notification. It SENDS NOTHING.
   *
   * What this does is call `requeueFailedNotification()`, which moves the row
   * to `retrying`, due now, with `attempts` back at 0. What delivers the
   * photograph is the next `NotificationService.sweep()` (every
   * `NOTIFY_SWEEP_INTERVAL_MS`), through `claimNotification()` and the same
   * `attemptDelivery()` that sends every other photo. There is no second
   * delivery path here, and there must never be one: a network call in this
   * handler would be a second place for the never-send-twice invariant to be
   * lost (D-09). The static gate on this file exists for that reason.
   *
   * The confirmation is enforced HERE and not in a dialog: the page is a GET
   * that changes nothing and this POST is the only write, so a request that
   * skips the page (a second tab, a replayed fetch) has nothing to piggyback on.
   *
   * Three outcomes, because they are three different answers:
   *   200 — re-armed.
   *   409 — the job EXISTS but is not in a state this door may touch: already
   *         delivered, still retrying, or failed with no photo URL to send.
   *         The row is not changed.
   *   404 — there is no such job at all.
   * A `delivered` row is the one that must never move, and it answers 409.
   */
  router.post('/api/notifications/resend', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { jobId?: unknown };
    const jobId = typeof body.jobId === 'string' ? body.jobId : '';
    if (!jobId) {
      res.status(404).json({ error: 'No such job' });
      return;
    }

    if (store.requeueFailedNotification(jobId)) {
      // One line per re-arm: the job id and no guest name, as a template string
      // so the winston masking formatters run. An audit trail for an act that
      // mails a person a photograph, not a record of who the person was.
      cmsNotificationLogger.info(
        `Re-armed failed notification for job ${jobId} to retrying with attempts reset to 0, by a confirmed operator action`,
      );
      res.status(200).json({ requeued: true });
      return;
    }

    // The store said no. Tell the three reasons apart; the failed list alone
    // cannot, because a `delivered` row is not in it. A job with a registration
    // exists; one with none does not.
    const failed = findFailed(jobId);
    if (failed && !failed.hasPhotoUrl) {
      res.status(409).json({ error: 'This notification has no photo URL and cannot be resent' });
      return;
    }
    if (store.getJobRegistration(jobId)) {
      res.status(409).json({ error: 'This notification is not in a failed state, so it was not resent' });
      return;
    }
    res.status(404).json({ error: 'No such job' });
  });

  return router;
}
