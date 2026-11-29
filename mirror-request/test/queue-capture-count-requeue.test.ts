import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import { QueueService, queueLogger } from '../src/queue/queueService';

// A requeued job keeps its id, so a shot counted on the abandoned dispatch
// must not be added onto the next attempt's SESSION_SUMMARY.

const RETAKE_GRACE_MS = 500;
const CONFIG = { SESSION_TIMEOUT_MS: 60_000, NEXT_GUEST_COUNTDOWN_MS: 5_000, SESSION_MAX_RETRIES: 2, RETAKE_GRACE_MS };

describe('captureCounts across a no-retry requeue', () => {
  let dir: string;
  let store: LocalStore;
  let service: QueueService;

  beforeEach(() => {
    vi.useFakeTimers();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-capture-requeue-'));
    store = new LocalStore(path.join(dir, 'test.sqlite'));
    store.enqueueJob({ id: 'job-x', queued_at: 1_000 });
    service = new QueueService(store, CONFIG);
    service.bindIsAgentOnline(() => false);
    service.bindSendCommand(() => true);
    service.bindAnnouncement(() => {});
  });

  afterEach(() => {
    service.stop();
    vi.useRealTimers();
    vi.restoreAllMocks();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function dispatch(): void {
    store.updateJobStatus('job-x', 'dispatched', 'dispatched_at', Date.now());
    store.setBoothBusy('job-x');
  }

  it('a disconnect requeue drops the abandoned dispatch’s shot count', () => {
    const info = vi.spyOn(queueLogger, 'info');
    dispatch();
    service.onAgentEvent('capture_start'); // counted against the bound job
    service.onAgentDisconnected(); // before session_start → requeued

    dispatch();
    service.bindIsAgentOnline(() => true);
    service.onAgentEvent('session_start', 'job-x', {});
    service.onAgentEvent('capture_start', 'job-x');
    service.onAgentEvent('session_end');
    vi.advanceTimersByTime(RETAKE_GRACE_MS);

    const summary = info.mock.calls.map(String).find((l) => l.startsWith('SESSION_SUMMARY job=job-x'));
    expect(summary).toContain('captures=1 ');
  });
});
