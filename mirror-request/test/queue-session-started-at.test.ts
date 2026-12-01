import { afterEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { LocalStore } from '../src/state/localStore';
import { QueueService } from '../src/queue/queueService';

// UAT 2026-12-01: session_started_at was declared but written by nothing, so
// /health's D10 count (sessions that started but never reached
// processing_start - a dropped trigger) read 0 forever.

const QUEUE_CONFIG = {
  SESSION_TIMEOUT_MS: 300_000,
  NEXT_GUEST_COUNTDOWN_MS: 7_000,
  SESSION_MAX_RETRIES: 2,
  BOOTH_RELEASE_TIMEOUT_MS: 120_000,
  RETAKE_GRACE_MS: 60_000,
};

let dir: string;
let store: LocalStore;
let service: QueueService;
afterEach(() => {
  service?.stop();
  store?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

function build(): void {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'queue-session-started-at-'));
  store = new LocalStore(path.join(dir, 'store.db'));
  service = new QueueService(store, QUEUE_CONFIG);
  service.bindIsAgentOnline(() => true);
  service.bindSendCommand(() => {});
  service.bindAnnouncement(() => {});
}

describe('session_started_at', () => {
  it('is stamped by the first session_start and kept by a retake, so D10 can count an untriggered session', () => {
    build();
    store.enqueueJob({ id: 'S1', queued_at: Date.now() });
    store.setBoothBusy('S1');

    const before = Date.now();
    service.onAgentEvent('session_start', 'S1', {});
    const first = store.getJob('S1')?.session_started_at;
    expect(first).toBeGreaterThanOrEqual(before);

    service.onAgentEvent('session_end', 'S1', {});
    service.onAgentEvent('session_start', 'S1', {}); // retake
    expect(store.getBoothAttempt().attemptNo).toBe(2);
    expect(store.getJob('S1')?.session_started_at).toBe(first);

    expect(store.countSessionsWithoutProcessingStart(before - 1, Date.now() + 1)).toBe(1);
  });
});
