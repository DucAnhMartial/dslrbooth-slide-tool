import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import { QueueService } from '../src/queue/queueService';

// A disconnect once session_start has opened an attempt is a guest standing
// in front of the camera: the Agent's outbox replays the session's events on
// reconnect, so the job must stay bound rather than be requeued and called
// twice. Only a disconnect before session_start keeps the requeue path.

const RETAKE_GRACE_MS = 500;
const CONFIG = { SESSION_TIMEOUT_MS: 60_000, NEXT_GUEST_COUNTDOWN_MS: 5_000, SESSION_MAX_RETRIES: 2, RETAKE_GRACE_MS };

describe('QueueService.onAgentDisconnected — mid-session', () => {
  let dir: string;
  let store: LocalStore;
  let online: boolean;
  let service: QueueService;

  beforeEach(() => {
    vi.useFakeTimers();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-disconnect-mid-session-'));
    store = new LocalStore(path.join(dir, 'test.sqlite'));
    store.enqueueJob({ id: 'job-x', queued_at: 1_000 });
    store.updateJobStatus('job-x', 'dispatched', 'dispatched_at', Date.now());
    store.setBoothBusy('job-x');
    online = true;
    service = new QueueService(store, CONFIG);
    service.bindIsAgentOnline(() => online);
    service.bindSendCommand(() => true);
    service.bindAnnouncement(() => {});
  });

  afterEach(() => {
    service.stop();
    vi.useRealTimers();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('after session_start keeps the job in_progress and the booth bound to it', () => {
    service.onAgentEvent('session_start', 'job-x', {});
    online = false;
    service.onAgentDisconnected();

    expect(store.getJob('job-x')!.status).toBe('in_progress');
    expect(store.getBoothState()).toBe('BUSY');
    expect(store.getBoothCurrentJobId()).toBe('job-x');
  });

  it('a session_end replayed after reconnect finalizes the job through the grace door', () => {
    service.onAgentEvent('session_start', 'job-x', {});
    online = false;
    service.onAgentDisconnected();
    online = true;
    service.onAgentEvent('session_end');
    vi.advanceTimersByTime(RETAKE_GRACE_MS);

    expect(store.getJob('job-x')!.status).toBe('no_photo');
    expect(store.getPendingPrint('job-x')?.status).toBe('resolved');
    expect(store.getBoothCurrentJobId()).toBeUndefined();
  });

  it('an outage that outlasts the session timeout requeues without charging a retry (D-01)', () => {
    service.onAgentEvent('session_start', 'job-x', {});
    online = false;
    service.onAgentDisconnected();
    vi.advanceTimersByTime(CONFIG.SESSION_TIMEOUT_MS);

    const job = store.getJob('job-x')!;
    expect(job.status).toBe('queued');
    expect(job.retries).toBe(0);
    expect(job.stall_reason ?? null).toBeNull();
    expect(store.getBoothState()).toBe('IDLE');
    expect(store.getBoothCurrentJobId()).toBeUndefined();
  });

  it('before session_start still requeues without charging a retry', () => {
    online = false;
    service.onAgentDisconnected();

    const job = store.getJob('job-x')!;
    expect(job.status).toBe('queued');
    expect(job.retries).toBe(0);
    expect(store.getBoothState()).toBe('IDLE');
  });
});
