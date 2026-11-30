import { labelLogger } from '../logging/logger';

/**
 * PHO-04 (audit H8): retry the image resolution that lost its first race.
 *
 * Until this existed, QueueService resolved a photo's share page exactly once,
 * with a 4 s timeout, swallowed every failure, and never tried again: one slow
 * moment on the network was a photo with no `image_url` for ever. This sweeper
 * is the retry, shaped like NotificationService on purpose (a timer that calls
 * sweep(), a re-entrancy flag, a bounded read, a try/catch per row) so a reader
 * who knows one knows the other.
 *
 * WHAT KEEPS IT BOUNDED. The read it makes has a `captured_at` window with BOTH
 * edges and a LIMIT, all inside the SQL (LocalStore.getEventPhotosNeedingImageUrl).
 * The upper edge (a minimum age, longer than the first resolution's timeout)
 * keeps the sweep off a row whose first attempt is still in flight; the lower
 * edge (a lookback) is what stops a row left NULL three days ago from being
 * retried every cycle for ever. A row that leaves the window is simply no longer
 * retried: there is no attempt counter to reset, which is the point.
 *
 * WHAT IT DOES NOT DO. It writes no SQL, imports no config, and never sets
 * `image_url` itself. The whole chain (resolve, download, write the file, set
 * the column) is the `resolveAndStore` callback it is given, and index.ts hands
 * it QueueService.resolveAndStorePhotoImage, the very method the capture path
 * calls. Two copies of that chain would drift apart, and in the direction that
 * only shows when the less-travelled one runs. It also does not backfill old
 * photos: those are outside any sane window by construction.
 *
 * Every instant here is an integer number of milliseconds taken from the
 * injectable `now()`. No rounding, no unit change, no Date: a row must not be
 * pushed in or out of the window by arithmetic.
 */
export const photoSweepLogger = labelLogger('photo-sweep');

/**
 * How long ONE retry may wait for the share page, passed to the resolver in
 * place of the capture path's 4 s. A retry that gives up at the bound the first
 * attempt just lost to would mostly lose again.
 */
export const PHOTO_SWEEP_RESOLVE_TIMEOUT_MS = 10_000;

export interface SweepWindow {
  fromMs: number;
  toMs: number;
}

/**
 * The window to read, or null when there is none to read.
 *
 * Null is "the sweep is OFF", not "nothing to do". An empty window (lookback no
 * larger than minimum age) or one built from a bad number makes the read return
 * zero rows because NOTHING WAS OBSERVED, and a caller that treated that as
 * "all clear" would be a gate passing on a state it cannot see. The non-finite
 * test is its own condition on purpose: `toMs <= fromMs` is FALSE for NaN, so
 * a NaN window would otherwise read as a valid one (same trap, same reasoning,
 * as the reconciliation window in ops/healthRoute.ts).
 */
export function resolveSweepWindow(nowMs: number, minAgeMs: number, lookbackMs: number): SweepWindow | null {
  const toMs = nowMs - minAgeMs;
  const fromMs = nowMs - lookbackMs;
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) return null;
  return { fromMs, toMs };
}

export interface PhotoImageSweeperDeps {
  store: PhotoSweepStore;
  resolveAndStore: (jobId: string, shareUrl: string, opts?: { timeoutMs?: number }) => Promise<void>;
  /** The route prefix that marks an `image_url` as already local. A parameter: its owner is photoAssetStore. */
  localPrefix: string;
  intervalMs: number;
  limit: number;
  /** Upper edge: a row must be at least this old (ms). Must exceed the first resolution's timeout. */
  minAgeMs: number;
  /** Lower edge: a row older than this (ms) is never retried. Must exceed minAgeMs. */
  lookbackMs: number;
  resolveTimeoutMs: number;
  now?: () => number;
}

export function createPhotoImageSweeper(deps: PhotoImageSweeperDeps): {
  start(): void;
  stop(): void;
  sweep(): Promise<void>;
} {
  const now = deps.now ?? (() => Date.now());
  let timer: NodeJS.Timeout | null = null;
  let sweeping = false;
  // jobIds being resolved right now. See the comment in sweep().
  const inFlight = new Set<string>();
  // True once the "sweep is OFF" warning has been written for the current run
  // of invalid windows. The check runs every cycle (30 s by default), so
  // warning each time would bury the one line that matters; it drops to debug
  // until the window is valid again, then the next failure warns afresh.
  let offWarned = false;

  async function sweep(): Promise<void> {
    // Defence in depth against interval re-entrancy, and explicitly NOT what
    // makes the sweep correct (the comment at NotificationService.sweep() says
    // the same of its own flag). Correctness is the SQL window and the
    // per-job inFlight set below.
    if (sweeping) return;
    sweeping = true;
    try {
      const window = resolveSweepWindow(now(), deps.minAgeMs, deps.lookbackMs);
      if (!window) {
        const message =
          'Photo image sweep is OFF: its window is empty or invalid (PHOTO_SWEEP_LOOKBACK_MS must be larger than ' +
          'PHOTO_SWEEP_MIN_AGE_MS, and both must be numbers). Photos whose first image resolution failed are NOT ' +
          'being retried until this is corrected.';
        if (offWarned) photoSweepLogger.debug(message);
        else photoSweepLogger.warn(message);
        offWarned = true;
        return;
      }
      offWarned = false;

      // Every event, not the legacy active_event pointer (nothing sets it with
      // several events running) and not only open ones (a just-closed event's
      // last photo may still be racing). The lookback window bounds the work.
      const rows: Array<{ jobId: string; photoUrl: string }> = [];
      try {
        for (const event of deps.store.listEvents()) {
          rows.push(
            ...deps.store.getEventPhotosNeedingImageUrl(event.id, window.fromMs, window.toMs, deps.limit, deps.localPrefix),
          );
        }
      } catch (err) {
        photoSweepLogger.warn(`Photo image sweep: could not read candidates, skipping this cycle: ${(err as Error).message}`);
        return;
      }

      for (const row of rows) {
        // An earlier cycle's call for this job may still be running (a slow
        // share page outlives the interval). Without this guard two cycles
        // would resolve, download and write the same jobId at once.
        if (inFlight.has(row.jobId)) continue;
        inFlight.add(row.jobId);
        try {
          await deps.resolveAndStore(row.jobId, row.photoUrl, { timeoutMs: deps.resolveTimeoutMs });
        } catch {
          // One bad row must not stop the next. The error message is NOT
          // logged: it can embed the guest's URL, which the log masker does not
          // recognise (D-13). The job id is enough to find the row.
          photoSweepLogger.warn(`Photo image sweep: unexpected error on job ${row.jobId}, continuing`);
        } finally {
          inFlight.delete(row.jobId);
        }
      }
    } finally {
      sweeping = false;
    }
  }

  return {
    start(): void {
      if (timer) return;
      timer = setInterval(() => {
        // sweep() has its own try/finally but can still reject (a throw from
        // the store before the first await). A rejection out of a timer is an
        // unhandled rejection in the process.
        sweep().catch((err: unknown) => {
          photoSweepLogger.warn(`Photo image sweep failed: ${(err as Error).message}`);
        });
      }, deps.intervalMs);
      // A forgotten sweeper must never keep the process (or vitest) alive.
      timer.unref();
    },
    stop(): void {
      if (timer) clearInterval(timer);
      timer = null;
    },
    sweep,
  };
}

/** The part of LocalStore the sweeper reads, so a test can hand it anything with this shape. */
export interface PhotoSweepStore {
  listEvents(): Array<{ id: string }>;
  getEventPhotosNeedingImageUrl(
    eventId: string,
    fromMs: number,
    toMs: number,
    limit: number,
    localPrefix: string,
  ): Array<{ jobId: string; photoUrl: string }>;
}
