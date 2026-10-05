import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import logger from '../src/logging/logger';

// STO-03 / audit H2. Ingesting one registration used to be three (poller) or
// four (/on-register) loose statements. Dying between markProcessed() and the
// queue_job INSERT left a processed_id row with no queue_job, and
// processed_id is exactly what both ingestion paths use to skip a guest, so
// that guest was lost for good, silently, with nothing logged.
//
// Every test here runs on a REAL LocalStore on its own temp file. The fault
// is injected into the real path (a throw from enqueueJobRow, which runs
// AFTER markProcessed inside ingestRegistration) and the resulting rows are
// read back — a transaction wrapper existing is not the same as the store
// being left clean after a fault.

function reg(id: string, extra: { raw_payload?: string } = {}) {
  return {
    id,
    name: 'Atomic Guest',
    email: `${id}@example.com`,
    phone: '',
    mode: 'print',
    registered_at: '2026-10-05 10:00:00.000000',
    queued_at: Date.now(),
    ...extra,
  };
}

describe('LocalStore.ingestRegistration — one transaction, fault injected right after markProcessed (STO-03)', () => {
  let dir: string;
  let store: LocalStore;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ingest-atomic-'));
    store = new LocalStore(path.join(dir, 'test.sqlite'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('1. a fault injected right after markProcessed leaves NOTHING: no processed_id, no registration, no job', () => {
    const id = 'atomic-1';
    vi.spyOn(store as unknown as Record<string, unknown>, 'enqueueJobRow').mockImplementation(() => {
      throw new Error('injected after markProcessed');
    });

    expect(() => store.ingestRegistration(reg(id))).toThrow('injected after markProcessed');

    // All three or none. Before STO-03, isProcessed(id) was true here: the
    // exact signature of H2.
    expect(store.isProcessed(id)).toBe(false);
    expect(store.getRegistration(id)).toBeUndefined();
    expect(store.getJob(id)).toBeUndefined();
  });

  it('2. control: the same harness with no fault leaves all three present', () => {
    const id = 'atomic-2';
    const result = store.ingestRegistration(reg(id));

    expect(result).toEqual({ enqueued: true });
    expect(store.isProcessed(id)).toBe(true);
    expect(store.getRegistration(id)).toBeDefined();
    expect(store.getJob(id)).toBeDefined();
  });

  it('3. after the fault, ingesting the same id again succeeds exactly once', () => {
    const id = 'atomic-3';
    vi.spyOn(store as unknown as Record<string, unknown>, 'enqueueJobRow').mockImplementationOnce(() => {
      throw new Error('injected once');
    });
    expect(() => store.ingestRegistration(reg(id))).toThrow('injected once');

    // mockImplementationOnce: the spy falls through to the real method now.
    expect(store.ingestRegistration(reg(id))).toEqual({ enqueued: true });

    const queued = store.getQueuedJobs().filter((j) => j.id === id);
    expect(queued).toHaveLength(1);
    expect(store.isProcessed(id)).toBe(true);
  });

  it('4. raw_payload is part of the same transaction: a fault leaves no registration row carrying it', () => {
    const id = 'atomic-4';
    vi.spyOn(store as unknown as Record<string, unknown>, 'enqueueJobRow').mockImplementation(() => {
      throw new Error('injected with raw_payload');
    });

    expect(() => store.ingestRegistration(reg(id, { raw_payload: '{"k":"v"}' }))).toThrow('injected with raw_payload');

    expect(store.getRegistration(id)).toBeUndefined();
    expect(store.isProcessed(id)).toBe(false);
  });

  it('4b. control for 4: without a fault the raw_payload lands on the registration row', () => {
    const id = 'atomic-4b';
    store.ingestRegistration(reg(id, { raw_payload: '{"k":"v"}' }));
    expect((store.getRegistration(id) as unknown as { raw_payload: string }).raw_payload).toBe('{"k":"v"}');
  });

  it('5. the log stays outside the transaction without changing meaning: position line for a new id, "already queued" for the second call', () => {
    const infoSpy = vi.spyOn(logger, 'info').mockImplementation(() => logger);
    const id = 'atomic-5';

    store.ingestRegistration(reg(id));
    const first = infoSpy.mock.calls.map((a) => String(a[0]));
    expect(first.some((m) => m.startsWith(`Queued job ${id} at position`))).toBe(true);
    expect(first.some((m) => m.includes('already queued'))).toBe(false);

    infoSpy.mockClear();
    expect(store.ingestRegistration(reg(id))).toEqual({ enqueued: false });
    const second = infoSpy.mock.calls.map((a) => String(a[0]));
    expect(second.some((m) => m.includes(`Job ${id} is already queued and was not re-queued`))).toBe(true);
    expect(second.some((m) => m.startsWith('Queued job'))).toBe(false);
  });

  it('5b. a fault emits NO "Queued job" line: the log only follows a committed transaction', () => {
    const infoSpy = vi.spyOn(logger, 'info').mockImplementation(() => logger);
    vi.spyOn(store as unknown as Record<string, unknown>, 'enqueueJobRow').mockImplementation(() => {
      throw new Error('injected');
    });

    expect(() => store.ingestRegistration(reg('atomic-5b'))).toThrow('injected');
    expect(infoSpy.mock.calls.map((a) => String(a[0])).some((m) => m.startsWith('Queued job'))).toBe(false);
  });

  it('6. public enqueueJob() is unchanged: a second call with the same id keeps the FIRST queued_at', () => {
    const id = 'atomic-6';
    store.enqueueJob({ id, queued_at: 1000 });
    store.enqueueJob({ id, queued_at: 2000 });

    const job = store.getJob(id);
    expect(job?.queued_at).toBe(1000);
    expect(store.getQueuedJobs().filter((j) => j.id === id)).toHaveLength(1);
  });
});
