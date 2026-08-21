import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueueService, queueLogger } from '../src/queue/queueService';
import type { LocalStore } from '../src/state/localStore';
import { createPendingPrintRegistry } from './helpers/pendingPrintRegistry';
import { NO_PHOTO_SWEEP_STUB } from './helpers/noPhotoSweep';

const JOB_ID = '7A7R6Y56';
const RETAKE_GRACE_MS = 500;

function buildStore() {
  let booth = 'IDLE';
  let currentJobId: string | undefined;
  let attemptOpen = false;
  let attemptNo = 0;
  const jobStatus: Record<string, string> = { [JOB_ID]: 'queued' };
  const pendingPrint = createPendingPrintRegistry();

  const store = {
    getBoothState: () => booth,
    getNextQueuedJob: () => jobStatus[JOB_ID] === 'queued' ? { id: JOB_ID } : undefined,
    setBoothState: (state: string) => { booth = state; currentJobId = undefined; attemptOpen = false; attemptNo = 0; },
    setBoothBusy: (jobId?: string | null) => { booth = 'BUSY'; currentJobId = jobId ?? undefined; attemptOpen = false; attemptNo = 0; },
    setBoothIdle: () => { booth = 'IDLE'; currentJobId = undefined; attemptOpen = false; attemptNo = 0; },
    setBoothTimeout: () => { booth = 'IDLE'; currentJobId = undefined; attemptOpen = false; attemptNo = 0; },
    getBoothCurrentJobId: () => currentJobId,
    setBoothCurrentJob: (jobId: string | null) => { currentJobId = jobId ?? undefined; },
    getBoothAttempt: () => ({ attemptOpen, attemptNo }),
    openBoothAttempt: () => { attemptOpen = true; attemptNo += 1; return { attemptOpen, attemptNo }; },
    closeBoothAttempt: () => { attemptOpen = false; },
    getJob: (id: string) => id === JOB_ID ? { id, status: jobStatus[id] } : undefined,
    updateJobStatus: (id: string, status: string) => { jobStatus[id] = status; },
    closeJobNoPhoto: (id: string) => { jobStatus[id] = 'no_photo'; return true; },
    getQueuedGuestSummaries: () => [],
    getQueueLength: () => jobStatus[JOB_ID] === 'queued' ? 1 : 0,
    getJobRegistration: () => undefined,
    getActiveEventId: () => undefined,
    ...pendingPrint.registry,
    requeueWithRetry: vi.fn(),
    requeueNoRetry: vi.fn(),
    failJob: vi.fn(),
    ...NO_PHOTO_SWEEP_STUB,
  } as unknown as LocalStore;

  return { store, jobStatus };
}

describe('QueueService — stale session_end before the bound session starts', () => {
  afterEach(() => vi.useRealTimers());

  it('replays 7A7R6Y56: no attempt-0 grace opens and the real session survives past the old deadline', () => {
    vi.useFakeTimers();
    const { store, jobStatus } = buildStore();
    const service = new QueueService(store, {
      SESSION_TIMEOUT_MS: 5_000,
      NEXT_GUEST_COUNTDOWN_MS: 5_000,
      SESSION_MAX_RETRIES: 2,
      RETAKE_GRACE_MS,
    });
    service.bindIsAgentOnline(() => true);
    service.bindSendCommand(() => {});
    service.bindAnnouncement(() => {});
    const warnSpy = vi.spyOn(queueLogger, 'warn');

    service.enqueueJob(JOB_ID);
    vi.advanceTimersByTime(5_000);
    expect(store.getBoothAttempt()).toEqual({ attemptOpen: false, attemptNo: 0 });

    service.onAgentEvent('session_end', JOB_ID, {});
    expect(warnSpy).toHaveBeenCalledWith(
      `session_end ignored for ${JOB_ID}: no attempt was ever opened — stale session_end from a previous session`,
    );
    expect(store.getBoothAttempt()).toEqual({ attemptOpen: false, attemptNo: 0 });

    service.onAgentEvent('session_start', JOB_ID, {});
    expect(store.getBoothAttempt()).toEqual({ attemptOpen: true, attemptNo: 1 });

    vi.advanceTimersByTime(RETAKE_GRACE_MS + 1);
    expect(jobStatus[JOB_ID]).toBe('in_progress');
    expect(store.getBoothState()).toBe('BUSY');
    expect(store.getBoothAttempt()).toEqual({ attemptOpen: true, attemptNo: 1 });

    service.stop();
  });
});
