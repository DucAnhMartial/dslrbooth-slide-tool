import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { LocalStore } from '../src/state/localStore';

// Audit 2026-11-29 K4 (code half): the VIEW is not scoped to an event, so a
// backlog queued before the operator activated today's event (136 October
// jobs in the 2026-11-29 backup) must not be dispatched into it.

const dirs: string[] = [];
const stores: LocalStore[] = [];

function makeStore(): LocalStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'queue-active-event-gate-'));
  dirs.push(dir);
  const store = new LocalStore(path.join(dir, 'store.db'));
  stores.push(store);
  return store;
}

function ingest(store: LocalStore, id: string, receivedAt: number): void {
  store.ingestRegistration({
    id, name: id, email: '', phone: '', mode: 'print', registered_at: new Date(receivedAt).toISOString(),
    received_at: receivedAt, queued_at: receivedAt,
  });
}

afterEach(() => {
  vi.useRealTimers();
  for (const s of stores.splice(0)) s.close();
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('dispatch gate on active_event activation', () => {
  it('no active event: the oldest queued job is next, as before', () => {
    const store = makeStore();
    ingest(store, 'OLD', Date.now() - 86_400_000);
    expect(store.getNextQueuedJob()?.id).toBe('OLD');
  });

  it('a job received before the event was activated is not dispatched; one received after is', () => {
    const store = makeStore();
    ingest(store, 'OLD', Date.now() - 86_400_000);
    store.setActiveEvent('evt-today');
    expect(store.getNextQueuedJob()).toBeUndefined();

    ingest(store, 'NEW', Date.now() + 1);
    expect(store.getNextQueuedJob()?.id).toBe('NEW');
  });

  it('re-activating the SAME event does not move the cut-off, so guests already waiting are still served', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000_000_000);
    const store = makeStore();
    store.setActiveEvent('evt-today');
    vi.setSystemTime(1_000_000_060_000);
    ingest(store, 'WAITING', Date.now());
    vi.setSystemTime(1_000_000_120_000);
    store.setActiveEvent('evt-today'); // operator re-saves / re-activates the running event
    expect(store.getNextQueuedJob()?.id).toBe('WAITING');
    expect(store.countQueuedJobsBlockedByEventGate()).toBe(0);
  });

  it('counts the queued jobs the gate holds back, so /health can warn', () => {
    const store = makeStore();
    ingest(store, 'OLD-1', Date.now() - 86_400_000);
    ingest(store, 'OLD-2', Date.now() - 86_400_000);
    expect(store.countQueuedJobsBlockedByEventGate()).toBe(0);

    store.setActiveEvent('evt-today');
    ingest(store, 'NEW', Date.now() + 1);
    expect(store.countQueuedJobsBlockedByEventGate()).toBe(2);
  });

  it('deleting the active event keeps the cut-off: the old backlog stays held, live guests keep their turn (audit N2)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000_000_000);
    const store = makeStore();
    ingest(store, 'OLD', Date.now() - 86_400_000);
    store.setActiveEvent('evt-today');
    vi.setSystemTime(1_000_000_060_000);
    ingest(store, 'WAITING', Date.now());
    vi.setSystemTime(1_000_000_120_000);
    store.setActiveEvent(null); // deleteEvent() of the active event does exactly this
    expect(store.getNextQueuedJob()?.id).toBe('WAITING');
    expect(store.countQueuedJobsBlockedByEventGate()).toBe(1);

    store.setActiveEvent('evt-next'); // a new event still moves the cut-off, as before
    expect(store.getNextQueuedJob()).toBeUndefined();
  });
});
