// RED-phase stub (15-04 Task 1): the interface is final, the behaviour is not.
// sweep() deliberately does nothing so the first test fails on an assertion
// about the row it should have filled, not on a missing import.
export interface PhotoSweepStore {
  getActiveEventId(): string | undefined;
  getEventPhotosNeedingImageUrl(
    eventId: string,
    fromMs: number,
    toMs: number,
    limit: number,
    localPrefix: string,
  ): Array<{ jobId: string; photoUrl: string }>;
}

export interface PhotoImageSweeperDeps {
  store: PhotoSweepStore;
  resolveAndStore: (jobId: string, shareUrl: string, opts?: { timeoutMs?: number }) => Promise<void>;
  localPrefix: string;
  intervalMs: number;
  limit: number;
  minAgeMs: number;
  lookbackMs: number;
  resolveTimeoutMs: number;
  now?: () => number;
}

export function createPhotoImageSweeper(_deps: PhotoImageSweeperDeps): {
  start(): void;
  stop(): void;
  sweep(): Promise<void>;
} {
  return { start() {}, stop() {}, async sweep() {} };
}
