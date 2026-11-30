import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalStore } from '../src/state/localStore';

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

function makeStore(): LocalStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'booth-scoped-'));
  const store = new LocalStore(path.join(dir, 'store.sqlite'));
  cleanups.push(() => {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return store;
}

function sql(store: LocalStore, statement: string, ...params: unknown[]): void {
  (store as unknown as { db: { prepare: (s: string) => { run: (...p: unknown[]) => void } } }).db
    .prepare(statement)
    .run(...params);
}

// Job creation stamps event_id in the event-intake task; here it is set directly.
function addJob(store: LocalStore, id: string, eventId: string | null, queuedAt: number): void {
  store.ingestRegistration({
    id,
    name: `Guest ${id}`,
    email: `${id}@example.invalid`,
    phone: '',
    mode: 'print',
    registered_at: '2026-11-30 10:00:00.000000',
    received_at: queuedAt,
    queued_at: queuedAt,
  });
  sql(store, 'UPDATE queue_job SET event_id = ? WHERE id = ?', eventId, id);
}

describe('booth-scoped store', () => {
  it('two scoped stores keep separate booth state', () => {
    const root = makeStore();
    const a = root.forBooth('booth-a', 'EA');
    const b = root.forBooth('booth-b', 'EB');

    a.setBoothBusy('job-a');
    b.setBoothIdle();

    expect(a.getBoothState()).toBe('BUSY');
    expect(a.getBoothCurrentJobId()).toBe('job-a');
    expect(b.getBoothState()).toBe('IDLE');
    expect(b.getBoothCurrentJobId()).toBeUndefined();
    expect(root.getBoothState()).toBe('IDLE');

    a.openBoothAttempt();
    expect(a.getBoothAttempt().attemptNo).toBe(1);
    expect(b.getBoothAttempt().attemptNo).toBe(0);
  });

  it('a scoped store only sees its own event\'s queue', () => {
    const root = makeStore();
    const t = Date.now();
    addJob(root, 'a1', 'EA', t + 1);
    addJob(root, 'b1', 'EB', t + 2);
    addJob(root, 'a2', 'EA', t + 3);
    const a = root.forBooth('booth-a', 'EA');
    const b = root.forBooth('booth-b', 'EB');

    expect(a.getQueuedJobs().map((j) => j.id)).toEqual(['a1', 'a2']);
    expect(b.getQueuedJobs().map((j) => j.id)).toEqual(['b1']);
    expect(a.getQueueLength()).toBe(2);
    expect(b.getQueueLength()).toBe(1);
    expect(a.getNextQueuedJob()?.id).toBe('a1');
    expect(b.getNextQueuedJob()?.id).toBe('b1');
    expect(a.getQueuedGuestSummaries().map((g) => g.jobId)).toEqual(['a1', 'a2']);
    expect(a.getQueuePosition('a2')).toBe(2);
    expect(b.getQueuePosition('a2')).toBeUndefined();

    root.updateJobStatus('b1', 'dispatched', 'dispatched_at', t + 10);
    expect(a.getInFlightJobs()).toEqual([]);
    expect(b.getInFlightJobs().map((j) => j.id)).toEqual(['b1']);
  });

  it('scoped sweeps never touch another event\'s pending prints / no-photo candidates', () => {
    const root = makeStore();
    const t = Date.now();
    addJob(root, 'a1', 'EA', t);
    addJob(root, 'b1', 'EB', t);
    addJob(root, 'a2', 'EA', t);
    addJob(root, 'b2', 'EB', t);
    for (const id of ['a2', 'b2']) {
      root.updateJobStatus(id, 'in_progress', 'acknowledged_at', t - 60_000);
    }
    for (const id of ['a1', 'b1']) {
      root.openOrOverwritePendingPrint({
        jobId: id, compositePath: `C:\\Prints\\${id}-stem.jpg`, attemptNo: 1, openedAt: t, expiresAt: t + 1,
      });
    }
    const a = root.forBooth('booth-a', 'EA');

    expect(a.getJobsAwaitingNoPhotoClose(t)).toEqual(['a2']);
    expect(a.findPendingPrintsByComposite('-stem').map((p) => p.jobId)).toEqual(['a1']);
    expect(a.countExpiredAwaitingPendingPrints(t + 5)).toBe(1);
    expect(a.expirePendingPrints(t + 5).map((p) => p.jobId)).toEqual(['a1']);
    expect(a.countExpiredAwaitingPendingPrints(t + 5)).toBe(0);
    expect(root.countExpiredAwaitingPendingPrints(t + 5)).toBe(1);
    expect(root.getPendingPrint('b1')?.status).toBe('awaiting');
  });

  it('a job with NULL event is invisible to every scoped store', () => {
    const root = makeStore();
    addJob(root, 'legacy', null, Date.now());
    const a = root.forBooth('booth-a', 'EA');

    expect(a.getQueuedJobs()).toEqual([]);
    expect(a.getQueueLength()).toBe(0);
    expect(a.getNextQueuedJob()).toBeUndefined();
    expect(a.getQueuedGuestSummaries()).toEqual([]);
    expect(root.getNextQueuedJob()?.id).toBe('legacy');
  });

  it('the root store behaves exactly as before (K4 gate still applies)', () => {
    const root = makeStore();
    const t = Date.now();
    addJob(root, 'old', 'EA', t - 60_000);
    sql(root, "INSERT OR REPLACE INTO active_event (id, event_id, updated_at) VALUES (1, NULL, ?)", new Date(t).toISOString());
    addJob(root, 'new', 'EA', t + 1);

    expect(root.getNextQueuedJob()?.id).toBe('new');
    expect(root.getQueueLength()).toBe(2);
    // A scoped store does not apply the global gate: intake already gated the job.
    expect(root.forBooth('booth-a', 'EA').getNextQueuedJob()?.id).toBe('old');
  });
});
