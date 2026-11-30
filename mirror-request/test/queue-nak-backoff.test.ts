import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import { QueueService } from '../src/queue/queueService';
// K9 (audit 2026-11-29): the no-retry policy keys on the Agent's own wording,
// so the strings are imported from the Agent — a reword there fails here.
import {
  NAK_START_IN_FLIGHT,
  NAK_AGENT_INACTIVE,
  NAK_LOCAL_SESSION_STARTED,
} from '../../dslrbooth-agent/src/commands';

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

  it('treats every Agent-authored "not now" refusal as a no-retry busy NAK', () => {
    // The Agent saying "not now" (a start in flight, the WS changed while it
    // waited, a walk-up session started at the booth meanwhile) is the booth's
    // state, never the guest's (D-01), so none may spend the guest's budget.
    for (const reason of [NAK_START_IN_FLIGHT, NAK_AGENT_INACTIVE, NAK_LOCAL_SESSION_STARTED]) {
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

  it('treats dslrBooth configuration faults measured in production as no-retry busy NAKs', () => {
    // D6/BTH-03: no retry cures these, so charging them fails the guest's job
    // for a fault that was never theirs. The first two are the Agent client's
    // wrappers (dslrbooth-agent/src/dslrbooth/client.ts), the last dslrBooth's own.
    for (const reason of [
      'Connection failed: connect ECONNREFUSED 127.0.0.1:1500',
      // Rust Agent cause chains (audit N1): Windows and Linux wording of a refused connect.
      'Connection failed: error sending request: client error (Connect): tcp connect error: No connection could be made because the target machine actively refused it. (os error 10061)',
      'Connection failed: error sending request: tcp connect error: Connection refused (os error 111)',
      'Invalid JSON response: <!DOCTYPE html><pre>Cannot GET /api/start</pre>',
      'Incorrect password',
    ]) {
      const { store, service, jobId } = setup(`JOB-${reason.slice(0, 6)}`);
      dispatch(store, jobId);
      service.onAgentAck(jobId, false, reason);
      expect(row(store, jobId)).toMatchObject({ status: 'queued', retries: 0 });
    }
  });

  it('a config fault never fails the guest: the queue is held, the fault is exposed, a good ack clears it', () => {
    const { store, service, jobId } = setup();
    for (let i = 0; i < 12; i += 1) {
      dispatch(store, jobId);
      service.onAgentAck(jobId, false, 'Incorrect password');
    }
    expect(row(store, jobId)).toMatchObject({ status: 'queued', retries: 0 });
    expect(service.getBoothFault()).toMatchObject({ reason: 'Incorrect password' });

    dispatch(store, jobId);
    service.onAgentAck(jobId, true);
    expect(service.getBoothFault()).toBeUndefined();
  });

  it('keeps other NAK reasons on the existing retry-charging path', () => {
    const { store, service, jobId } = setup();
    dispatch(store, jobId);
    service.onAgentAck(jobId, false, 'trigger port unavailable');
    expect(row(store, jobId)).toMatchObject({ status: 'queued', retries: 1 });
  });
});
