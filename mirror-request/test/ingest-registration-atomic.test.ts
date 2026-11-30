import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import express from 'express';
import request from 'supertest';
import { LocalStore } from '../src/state/localStore';
import logger from '../src/logging/logger';
import { DBPoller } from '../src/ingestion/dbPoller';
import { createMirrorReceiver } from '../src/ingestion/mirrorReceiver';
import { jsonWithRawBody } from '../src/ingestion/webhookAuth';
import { openWebhookEvent } from './helpers/webhookEvent';

// dbPoller.ts loads mysql2 through a lazy runtime require(); the established
// way to intercept it (see test/db-poller.test.ts) is to spy on the real
// module object's createPool, which is the same object that require() returns.
const nodeRequire = createRequire(import.meta.url);
const mysql2Promise = nodeRequire('mysql2/promise');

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

// Level 2: the same fault, injected into the REAL ingestion paths. Test 1
// proves the store; these prove the poller and /on-register actually use it.
describe('the two ingestion paths share one atomic ingestRegistration (STO-03)', () => {
  let dir: string;
  let store: LocalStore;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ingest-atomic-paths-'));
    store = new LocalStore(path.join(dir, 'test.sqlite'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  describe('DBPoller', () => {
    const dbConfig = { host: 'h', port: 3306, database: 'd', user: 'u', password: 'pw' };
    const REGISTERED_AT = '2026-10-05 10:00:00.000000';
    const row = {
      id: 'poller-atomic-1',
      name: 'Poller Guest',
      email: 'poller@example.com',
      phone: '',
      mode: 'print',
      registered_at: REGISTERED_AT,
      ets_event_code: 'EVT-ATOMIC',
    };
    let queryMock: ReturnType<typeof vi.fn>;
    let warnSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      queryMock = vi.fn().mockResolvedValue([[row]]);
      // Multi-event intake: only a ticket of an open, linked event gets a job.
      const ev = store.createEvent({ name: 'Atomic' });
      store.linkEventToEts(ev.id, 'EVT-ATOMIC');
      store.openEvent(ev.id, 0);
      vi.spyOn(mysql2Promise, 'createPool').mockReturnValue({
        getConnection: vi.fn().mockResolvedValue({ query: queryMock, release: vi.fn() }),
        end: vi.fn().mockResolvedValue(undefined),
      });
      warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => logger);
    });

    const cycleFailed = () =>
      warnSpy.mock.calls.filter((a) => typeof a[0] === 'string' && a[0].includes('DB poller cycle failed'));

    // doPoll() is private; the interval is not what is under test, so the
    // second cycle is driven directly instead of waiting on a timer.
    const pollOnce = (poller: DBPoller) => (poller as unknown as { doPoll(): Promise<void> }).doPoll();

    it('7. a fault mid-ingest leaves nothing and the cursor still; the NEXT poll ingests the guest exactly once and advances the cursor', async () => {
      const spy = vi
        .spyOn(store as unknown as Record<string, unknown>, 'enqueueJobRow')
        .mockImplementationOnce(() => {
          throw new Error('injected');
        });

      const poller = new DBPoller(3_600_000, 50, store, dbConfig);
      poller.start();
      await vi.waitFor(() => expect(cycleFailed()).toHaveLength(1));

      // After cycle one: the store is empty of this guest and the cursor has
      // not moved, so the row will be read again.
      expect(store.getRegistration(row.id)).toBeUndefined();
      expect(store.getJob(row.id)).toBeUndefined();
      expect(store.isProcessed(row.id)).toBe(false);
      expect(store.getCursor('registrations')).toBeUndefined();
      expect(cycleFailed()).toHaveLength(1);

      // Cycle two, same source row, no fault: the guest is ingested ONCE.
      await pollOnce(poller);
      expect(spy).toHaveBeenCalledTimes(2);
      expect(store.getQueuedJobs().filter((j) => j.id === row.id)).toHaveLength(1);
      expect(store.isProcessed(row.id)).toBe(true);
      expect(store.getCursor('registrations')).toBe(REGISTERED_AT);

      // Cycle three: the cursor moved, but even if the source returned the row
      // again isProcessed() skips it, so it stays one job.
      await pollOnce(poller);
      expect(store.getQueuedJobs().filter((j) => j.id === row.id)).toHaveLength(1);

      poller.stop();
    });

    it('8. control for 7: no fault, one poll, one job, processed, cursor advanced', async () => {
      const poller = new DBPoller(3_600_000, 50, store, dbConfig);
      poller.start();
      await vi.waitFor(() => expect(store.getCursor('registrations')).toBe(REGISTERED_AT));

      expect(store.getQueuedJobs().filter((j) => j.id === row.id)).toHaveLength(1);
      expect(store.isProcessed(row.id)).toBe(true);
      expect(cycleFailed()).toHaveLength(0);

      poller.stop();
    });
  });

  describe('POST /on-register', () => {
    const SECRET = '';
    let onEnqueue: ReturnType<typeof vi.fn>;
    let app: express.Express;
    let eventCode: string;

    beforeEach(() => {
      onEnqueue = vi.fn();
      eventCode = openWebhookEvent(store);
      app = express();
      app.use(jsonWithRawBody());
      // hmacSecret '' disables signature checking: auth is not what is under
      // test here, and an empty whitelist allows every peer.
      app.use(createMirrorReceiver(store, [], { hmacSecret: SECRET, timestampSkewMs: 300_000, dedupWindowMs: 300_000, onEnqueue }));
    });

    const body = (id: string, extra: Record<string, string> = {}) => ({
      id,
      name: 'Webhook Guest',
      email: '',
      phone: '',
      mode: 'standard',
      event_code: eventCode,
      ...extra,
    });

    it('9. a successful POST goes through the one transaction: one job and raw_payload present on the registration', async () => {
      const id = 'receiver-atomic-9';
      const res = await request(app).post('/on-register').send(body(id));

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ accepted: true, jobId: id });
      expect(store.getQueuedJobs().filter((j) => j.id === id)).toHaveLength(1);
      expect(store.isProcessed(id)).toBe(true);
      const raw = (store.getRegistration(id) as unknown as { raw_payload: string | null }).raw_payload;
      expect(raw).not.toBeNull();
      expect(JSON.parse(raw as string)).toEqual(body(id));
      expect(onEnqueue).toHaveBeenCalledTimes(1);
      expect(onEnqueue).toHaveBeenCalledWith(id);
    });

    it('10. a fault mid-ingest leaves no processed_id, so re-POSTing the same payload is ingested (the isProcessed gate does not block it forever)', async () => {
      const id = 'receiver-atomic-10';
      vi.spyOn(store as unknown as Record<string, unknown>, 'enqueueJobRow').mockImplementationOnce(() => {
        throw new Error('injected');
      });

      const failed = await request(app).post('/on-register').send(body(id));
      expect(failed.status).toBe(500);
      expect(store.isProcessed(id)).toBe(false);
      expect(store.getRegistration(id)).toBeUndefined();
      expect(store.getJob(id)).toBeUndefined();
      expect(onEnqueue).not.toHaveBeenCalled();

      const retried = await request(app).post('/on-register').send(body(id));
      expect(retried.status).toBe(200);
      expect(retried.body).toEqual({ accepted: true, jobId: id });
      expect(store.getQueuedJobs().filter((j) => j.id === id)).toHaveLength(1);
      expect(store.isProcessed(id)).toBe(true);
    });

    it('11. both early-return doors are unchanged and still sit before any write', async () => {
      // Door 1: an id already in processed_id echoes itself and writes nothing.
      store.markProcessed('receiver-atomic-11a');
      const byProcessed = await request(app).post('/on-register').send(body('receiver-atomic-11a'));
      expect(byProcessed.status).toBe(200);
      expect(byProcessed.body).toEqual({ duplicate: true }); // no job behind this id, so no jobId is echoed (multi-event)
      expect(store.getJob('receiver-atomic-11a')).toBeUndefined();
      expect(store.getRegistration('receiver-atomic-11a')).toBeUndefined();

      // The former door 2 (same email, different id) is gone (audit
      // 2026-11-29 K13/D8): the second ticket is its own guest.
      const first = await request(app).post('/on-register').send(body('receiver-atomic-11b', { email: 'same@example.com' }));
      expect(first.body).toEqual({ accepted: true, jobId: 'receiver-atomic-11b' });
      const second = await request(app).post('/on-register').send(body('receiver-atomic-11c', { email: 'same@example.com' }));
      expect(second.status).toBe(200);
      expect(second.body).toEqual({ accepted: true, jobId: 'receiver-atomic-11c' });
      expect(store.getJob('receiver-atomic-11c')).toBeDefined();
      expect(onEnqueue).toHaveBeenCalledTimes(2);
    });
  });
});
