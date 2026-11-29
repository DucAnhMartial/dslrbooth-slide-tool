import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import { QueueService } from '../src/queue/queueService';

const dirs: string[] = [];
const stores: LocalStore[] = [];
const CONFIG = {
  SESSION_TIMEOUT_MS: 300_000,
  NEXT_GUEST_COUNTDOWN_MS: 5_000,
  SESSION_MAX_RETRIES: 2,
  BOOTH_RELEASE_TIMEOUT_MS: 120_000,
  RETAKE_GRACE_MS: 20_000,
};

function setup(jobId = 'JOB-NAK') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'queue-nak-backoff-'));
  dirs.push(dir);
  const store = new LocalStore(path.join(dir, 'test.sqlite'));
  stores.push(store);
  store.upsertRegistration({ id: jobId, name: 'Khách thử', email: '', phone: '', mode: 'standard', registered_at: new Date().toISOString() });
  store.enqueueJob({ id: jobId, queued_at: Date.now() });
  const service = new QueueService(store, CONFIG);
  const sendCommand = vi.fn(() => true);
  service.bindSendCommand(sendCommand);
  service.bindAnnouncement(() => {});
  service.bindNotificationService({ sendPhotoLink: async () => {} });
  service.bindIsAgentOnline(() => true);
  return { store, service, sendCommand, jobId };
}

/** What dispatchJob() writes: an ack only applies to the bound, dispatched job. */
function dispatch(store: LocalStore, jobId: string): void {
  store.updateJobStatus(jobId, 'dispatched', 'dispatched_at', Date.now());
  store.setBoothBusy(jobId);
}

function row(store: LocalStore, id: string): Record<string, unknown> {
  return (store as unknown as { db: { prepare: (sql: string) => { get: (value: string) => Record<string, unknown> } } }).db
    .prepare('SELECT * FROM queue_job WHERE id = ?').get(id);
}

afterEach(() => {
  vi.useRealTimers();
  while (stores.length) stores.pop()?.close();
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe('QueueService busy booth NAK backoff', () => {
  it('requeues without charging a retry and holds only the next dispatch', () => {
    vi.useFakeTimers();
    const { store, service, sendCommand, jobId } = setup();
    service.start();
    vi.advanceTimersByTime(250 + CONFIG.NEXT_GUEST_COUNTDOWN_MS);
    expect(sendCommand).toHaveBeenCalledTimes(1);

    service.onAgentAck(jobId, false, 'dslrBooth is not on the start screen');
    expect(row(store, jobId)).toMatchObject({ status: 'queued', retries: 0 });
    expect(store.getBoothState()).toBe('IDLE');

    vi.advanceTimersByTime(9_999);
    expect(sendCommand).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1 + CONFIG.NEXT_GUEST_COUNTDOWN_MS);
    expect(sendCommand).toHaveBeenCalledTimes(2);
    service.stop();
  });

  it('fails after eight consecutive busy refusals with the dedicated reason', () => {
    const { store, service, jobId } = setup();
    for (let i = 0; i < 8; i += 1) {
      dispatch(store, jobId);
      service.onAgentAck(jobId, false, 'Not on the start screen');
    }
    expect(row(store, jobId)).toMatchObject({ status: 'failed', retries: 0, stall_reason: 'booth_busy_timeout' });
  });

  it('treats the Agent\'s own busy and connection-changed refusals as no-retry busy NAKs', () => {
    // Both are the Agent saying "not now" after a WS drop and redispatch — a
    // system-side fault (D-01), so they must not spend the guest's budget.
    for (const reason of [
      'busy: a start_session is already in progress',
      'agent stopped or disconnected while waiting for the start screen',
    ]) {
      vi.useFakeTimers();
      const { store, service, jobId } = setup(`JOB-${reason.slice(0, 4)}`);
      service.start();
      vi.advanceTimersByTime(250 + CONFIG.NEXT_GUEST_COUNTDOWN_MS);
      service.onAgentAck(jobId, false, reason);
      expect(row(store, jobId)).toMatchObject({ status: 'queued', retries: 0 });
      service.stop();
      vi.useRealTimers();
    }
  });

  it('keeps other NAK reasons on the existing retry-charging path', () => {
    const { store, service, jobId } = setup();
    dispatch(store, jobId);
    service.onAgentAck(jobId, false, 'trigger port unavailable');
    expect(row(store, jobId)).toMatchObject({ status: 'queued', retries: 1 });
  });
});
