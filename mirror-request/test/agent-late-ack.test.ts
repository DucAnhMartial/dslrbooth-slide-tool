import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import { QueueService } from '../src/queue/queueService';

// The Agent replays acks from its outbox after a reconnect, so an ack can
// arrive for a dispatch that has since been requeued, re-dispatched or
// finished. Only an ack for the job the booth is bound to, in a status that
// ack can still move, may change anything.

const CONFIG = { SESSION_TIMEOUT_MS: 60_000, NEXT_GUEST_COUNTDOWN_MS: 5_000, SESSION_MAX_RETRIES: 2 };

describe('QueueService.onAgentAck — late acks', () => {
  let dir: string;
  let store: LocalStore;
  let service: QueueService;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-late-ack-'));
    store = new LocalStore(path.join(dir, 'test.sqlite'));
    store.enqueueJob({ id: 'job-a', queued_at: 1_000 });
    store.enqueueJob({ id: 'job-b', queued_at: 2_000 });
    service = new QueueService(store, CONFIG);
    service.bindIsAgentOnline(() => false); // keep tick() from re-announcing
    service.bindSendCommand(() => true);
  });

  afterEach(() => {
    service.stop();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('a late NAK for a requeued job leaves the booth BUSY for the other dispatch', () => {
    store.updateJobStatus('job-b', 'dispatched', 'dispatched_at', Date.now());
    store.setBoothBusy('job-b');

    service.onAgentAck('job-a', false, 'late');

    expect(store.getBoothState()).toBe('BUSY');
    expect(store.getBoothCurrentJobId()).toBe('job-b');
    expect(store.getJob('job-a')!.status).toBe('queued');
    expect(store.getJob('job-a')!.retries).toBe(0);
  });

  it('a late NAK for a completed job leaves it completed', () => {
    store.updateJobStatus('job-a', 'completed', 'completed_at', Date.now());
    store.setBoothBusy('job-a');

    service.onAgentAck('job-a', false, 'late');

    expect(store.getJob('job-a')!.status).toBe('completed');
  });

  it('a late ok-ack while the booth is IDLE does not bind the booth', () => {
    store.updateJobStatus('job-a', 'dispatched', 'dispatched_at', Date.now());
    store.setBoothIdle();

    service.onAgentAck('job-a', true);

    expect(store.getBoothCurrentJobId()).toBeUndefined();
    expect(store.getJob('job-a')!.status).toBe('dispatched');
  });

  it('requeue and fail writes never move a terminal job', () => {
    store.updateJobStatus('job-a', 'completed', 'completed_at', Date.now());

    store.requeueNoRetry('job-a');
    store.requeueWithRetry('job-a');
    store.failJob('job-a', 'agent_nak');

    const job = store.getJob('job-a')!;
    expect(job.status).toBe('completed');
    expect(job.retries).toBe(0);
  });
});
