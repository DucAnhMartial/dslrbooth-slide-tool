import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { WebSocket } from 'ws';
import { AgentServer } from '../src/agent/agentServer';
import { LocalStore } from '../src/state/localStore';
import {
  AGENT_EVENT_CLOCK_SKEW_TOLERANCE_MS,
  QueueService,
  queueLogger,
} from '../src/queue/queueService';
import { createPendingPrintRegistry } from './helpers/pendingPrintRegistry';
import { NO_PHOTO_SWEEP_STUB } from './helpers/noPhotoSweep';

// AGT-09 / M1: a replayed `session_end` older than the current guest's
// dispatch/ack mark must not close the guest who is shooting right now — and
// the clamp must stay narrow (session_end only), because `timestamp <
// updated_at` is a LEGITIMATE condition for a late `file_upload`.
//
// Every store here is either a real LocalStore on a mkdtemp directory or a
// plain object. No argument-less LocalStore or QueueService constructor is
// used, and the queue-service factory that builds its own QueueService is not
// called: each of those resolves the PRODUCTION database.

const JOB_ID = 'STALE0001';
const RETAKE_GRACE_MS = 500;
const SKEW = AGENT_EVENT_CLOCK_SKEW_TOLERANCE_MS;

const QUEUE_CONFIG = {
  SESSION_TIMEOUT_MS: 300_000,
  NEXT_GUEST_COUNTDOWN_MS: 7_000,
  SESSION_MAX_RETRIES: 2,
  BOOTH_RELEASE_TIMEOUT_MS: 120_000,
  RETAKE_GRACE_MS,
};

function makeRealStore(): { store: LocalStore; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'queue-stale-session-end-'));
  const store = new LocalStore(path.join(dir, 'store.db'));
  return { store, dir };
}

/** Booth bound to JOB_ID with attempt 1 open — guest B is shooting right now. */
function startGuest(service: QueueService, store: LocalStore): number {
  store.enqueueJob({ id: JOB_ID, queued_at: Date.now() });
  store.setBoothBusy(JOB_ID);
  service.onAgentEvent('session_start', JOB_ID, {});
  expect(store.getBoothAttempt()).toEqual({ attemptOpen: true, attemptNo: 1 });
  return Date.parse(store.getBoothStateDetailed().updated_at);
}

describe('AGT-09 — stale session_end over the real WebSocket transport', () => {
  let dir: string;
  let server: http.Server;
  let agentServer: AgentServer;
  let store: LocalStore;
  let service: QueueService;
  let client: WebSocket;
  let seq = 0;

  beforeEach(async () => {
    ({ store, dir } = makeRealStore());
    service = new QueueService(store, { ...QUEUE_CONFIG, RETAKE_GRACE_MS: 60_000 });
    service.bindIsAgentOnline(() => true);
    service.bindSendCommand(() => {});
    service.bindAnnouncement(() => {});
    server = http.createServer();
    agentServer = new AgentServer({ store });
    // The same wiring the queue-service factory has at its registerEventHandler
    // line, written out here because that factory cannot be called without
    // opening the production DB (a source gate covers the real line).
    agentServer.registerEventHandler((eventType, jobId, payload, meta) =>
      service.onAgentEvent(eventType, jobId, payload, meta));
    agentServer.start(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('missing address');
    client = new WebSocket(`ws://127.0.0.1:${address.port}/agent`, {
      headers: { authorization: 'Bearer test-agent-token' },
    });
    await new Promise<void>((resolve, reject) => {
      client.once('open', resolve);
      client.once('error', reject);
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    service?.stop();
    client?.close();
    agentServer?.stop();
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    store?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** Sends an identified event frame and resolves once the server acks it,
   *  i.e. once onAgentEvent has RETURNED (AGT-07 acks only after applying). */
  function sendEvent(frame: Record<string, unknown>): Promise<void> {
    const eventId = `evt-stale-${++seq}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no event_ack for ${eventId}`)), 2_000);
      client.once('message', (raw) => {
        clearTimeout(timer);
        const msg = JSON.parse(raw.toString()) as { type?: string; event_id?: string };
        if (msg.type === 'event_ack' && msg.event_id === eventId) resolve();
        else reject(new Error(`unexpected message: ${raw.toString()}`));
      });
      client.send(JSON.stringify({ type: 'event', event_id: eventId, ...frame }));
    });
  }

  it('Test 1: a session_end older than updated_at by 60s is dropped with a delta_ms warn; the open attempt survives', async () => {
    const updatedAtMs = startGuest(service, store);
    const warnSpy = vi.spyOn(queueLogger, 'warn');
    const infoSpy = vi.spyOn(queueLogger, 'info');

    await sendEvent({ event: 'session_end', jobId: JOB_ID, payload: {}, timestamp: updatedAtMs - 60_000 });

    expect(store.getBoothAttempt()).toEqual({ attemptOpen: true, attemptNo: 1 });
    expect(store.getBoothCurrentJobId()).toBe(JOB_ID);
    expect(store.getBoothState()).toBe('BUSY');
    expect(warnSpy).toHaveBeenCalledWith(
      // Intentional 18-07 change: the warn now ends with a `ref=` token.
      // startGuest() sends session_start WITHOUT meta, so no booth-clock mark
      // exists and the clamp used its updated_at fall-back. The behaviour and
      // delta_ms are unchanged; this is not a loosened gate.
      `session_end dropped as stale replay: job=${JOB_ID} delta_ms=60000 ref=booth_updated_at`,
    );
    expect(infoSpy).not.toHaveBeenCalledWith(expect.stringContaining('Grace opened'));
  });

  it('Test 2 (control): the same frame with a FRESH timestamp reaches sessionEnded() and opens grace', async () => {
    const updatedAtMs = startGuest(service, store);
    const warnSpy = vi.spyOn(queueLogger, 'warn');
    const infoSpy = vi.spyOn(queueLogger, 'info');

    await sendEvent({ event: 'session_end', jobId: JOB_ID, payload: {}, timestamp: updatedAtMs + 1_000 });

    expect(store.getBoothAttempt()).toEqual({ attemptOpen: false, attemptNo: 1 });
    expect(infoSpy).toHaveBeenCalledWith(expect.stringContaining(`Grace opened for job ${JOB_ID}`));
    expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining('dropped as stale replay'));
  });

  it('Test 3 (backward compatible): a frame with NO timestamp behaves as today and the store is not read for it', async () => {
    startGuest(service, store);
    const detailSpy = vi.spyOn(store, 'getBoothStateDetailed');
    const warnSpy = vi.spyOn(queueLogger, 'warn');

    await sendEvent({ event: 'session_end', jobId: JOB_ID, payload: {} });

    expect(detailSpy).not.toHaveBeenCalled();
    expect(store.getBoothAttempt()).toEqual({ attemptOpen: false, attemptNo: 1 });
    expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining('dropped as stale replay'));
  });

  it('Test 12 (WR-01, the gap): the SAME guest\'s replayed session_start + session_end, both 2 minutes old, still closes the attempt', async () => {
    // The outbox path: the Agent lost its link (or the service restarted)
    // mid-session and now replays BOTH frames with their original booth-clock
    // timestamps. The replayed session_start pushes booth_state.updated_at to
    // "now" (sessionAcked -> setBoothCurrentJob), so a clamp measured against
    // updated_at would call this guest's own session_end a stale replay.
    store.enqueueJob({ id: JOB_ID, queued_at: Date.now() });
    store.setBoothBusy(JOB_ID);
    const warnSpy = vi.spyOn(queueLogger, 'warn');
    const infoSpy = vi.spyOn(queueLogger, 'info');
    const now = Date.now();

    await sendEvent({ event: 'session_start', jobId: JOB_ID, payload: {}, timestamp: now - 120_000 });
    expect(store.getBoothAttempt()).toEqual({ attemptOpen: true, attemptNo: 1 });
    await sendEvent({ event: 'session_end', jobId: JOB_ID, payload: {}, timestamp: now - 90_000 });

    expect(store.getBoothAttempt()).toEqual({ attemptOpen: false, attemptNo: 1 });
    expect(infoSpy).toHaveBeenCalledWith(expect.stringContaining(`Grace opened for job ${JOB_ID}`));
    expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining('dropped as stale replay'));
  });

  it('Test 13 (M1 stays closed on the new reference): another guest\'s stale session_end after the attempt opened is still dropped', async () => {
    store.enqueueJob({ id: JOB_ID, queued_at: Date.now() });
    store.setBoothBusy(JOB_ID);
    const warnSpy = vi.spyOn(queueLogger, 'warn');
    const startedAt = Date.now();

    await sendEvent({ event: 'session_start', jobId: JOB_ID, payload: {}, timestamp: startedAt });
    expect(store.getBoothAttempt()).toEqual({ attemptOpen: true, attemptNo: 1 });

    // A replayed session_end from the PREVIOUS guest: different jobId, and
    // 2 minutes older than the session_start that opened the current attempt.
    await sendEvent({ event: 'session_end', jobId: 'PREVIOUS-GUEST', payload: {}, timestamp: startedAt - 120_000 });

    // BEHAVIOURAL assertion: the clamp genuinely stopped the close.
    expect(store.getBoothAttempt()).toEqual({ attemptOpen: true, attemptNo: 1 });
    // TOKEN assertion: it ran against the attempt_start reference.
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('dropped as stale replay'));
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('ref=attempt_start'));
  });
});

describe('AGT-09 — the clamp is narrow, bounded by a tolerance, and its premise is measured', () => {
  let dir: string;
  let store: LocalStore;
  let service: QueueService;

  beforeEach(() => {
    vi.useFakeTimers();
    ({ store, dir } = makeRealStore());
    service = new QueueService(store, QUEUE_CONFIG);
    service.bindIsAgentOnline(() => true);
    service.bindSendCommand(() => {});
    service.bindAnnouncement(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    service?.stop();
    store?.close();
    vi.useRealTimers();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('Test 6: at tolerance-1 and at exactly the tolerance the session_end is NOT dropped (strict <)', () => {
    const updatedAtMs = startGuest(service, store);
    const warnSpy = vi.spyOn(queueLogger, 'warn');

    service.onAgentEvent('session_end', JOB_ID, {}, { timestamp: updatedAtMs - (SKEW - 1) });
    expect(store.getBoothAttempt()).toEqual({ attemptOpen: false, attemptNo: 1 });
    expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining('dropped as stale replay'));

    // Same boundary, exactly at the tolerance: `eventAt + SKEW < boothAt` is
    // false when they are equal, so this one is also delivered.
    store.openBoothAttempt();
    service.onAgentEvent('session_end', JOB_ID, {}, { timestamp: updatedAtMs - SKEW });
    expect(store.getBoothAttempt().attemptOpen).toBe(false);
    expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining('dropped as stale replay'));
  });

  it('Test 7: at tolerance+1 the session_end IS dropped and delta_ms equals the constructed skew', () => {
    const updatedAtMs = startGuest(service, store);
    const warnSpy = vi.spyOn(queueLogger, 'warn');

    service.onAgentEvent('session_end', JOB_ID, {}, { timestamp: updatedAtMs - (SKEW + 1) });

    expect(store.getBoothAttempt()).toEqual({ attemptOpen: true, attemptNo: 1 });
    expect(warnSpy).toHaveBeenCalledWith(
      // Same intentional 18-07 suffix as Test 1: no meta on session_start, so
      // the fall-back reference (booth_updated_at) is the one that ran.
      `session_end dropped as stale replay: job=${JOB_ID} delta_ms=${SKEW + 1} ref=booth_updated_at`,
    );
  });

  it('Test 8 (anti-over-clamping): a file_upload OLDER than updated_at still reaches onFileUpload', () => {
    const updatedAtMs = startGuest(service, store);
    const warnSpy = vi.spyOn(queueLogger, 'warn');
    const onFileUpload = vi
      .spyOn(service as unknown as { onFileUpload: (j: string, p: Record<string, unknown>) => void }, 'onFileUpload')
      .mockImplementation(() => {});
    const payload = { photoUrl: 'https://example.invalid/a.jpg', param3: 'print' };

    // Guest A's photo arriving after the booth moved to B: its timestamp is
    // legitimately BEFORE booth_state.updated_at (Phase 12 SC2).
    service.onAgentEvent('file_upload', 'JOB-A', payload, { timestamp: updatedAtMs - 60_000 });

    expect(onFileUpload).toHaveBeenCalledTimes(1);
    expect(onFileUpload).toHaveBeenCalledWith('JOB-A', payload);
    expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining('dropped as stale replay'));
  });

  it('Test 8b (anti-over-clamping): a printing and a processing_start OLDER than updated_at still reach onPrintComposite', () => {
    const updatedAtMs = startGuest(service, store);
    const onPrintComposite = vi
      .spyOn(
        service as unknown as { onPrintComposite: (e: string, j: string | undefined, p: Record<string, unknown>) => void },
        'onPrintComposite',
      )
      .mockImplementation(() => {});

    service.onAgentEvent('printing', 'JOB-A', { param1: 'C:\\Prints\\a.jpg' }, { timestamp: updatedAtMs - 60_000 });
    service.onAgentEvent('processing_start', 'JOB-A', { param2: 'C:\\Prints\\a.jpg' }, { timestamp: updatedAtMs - 60_000 });

    expect(onPrintComposite).toHaveBeenCalledTimes(2);
  });

  it('Test 9: a session_start OLDER than updated_at is NOT clamped and still opens attempt 1', () => {
    store.enqueueJob({ id: JOB_ID, queued_at: Date.now() });
    store.setBoothBusy(JOB_ID);
    const updatedAtMs = Date.parse(store.getBoothStateDetailed().updated_at);
    expect(store.getBoothAttempt()).toEqual({ attemptOpen: false, attemptNo: 0 });
    const warnSpy = vi.spyOn(queueLogger, 'warn');

    // The booth clock runs behind the server: the very first session_start
    // carries a timestamp before the dispatch mark. Dropping it would break
    // every session.
    service.onAgentEvent('session_start', JOB_ID, {}, { timestamp: updatedAtMs - 60_000 });

    expect(store.getBoothAttempt()).toEqual({ attemptOpen: true, attemptNo: 1 });
    expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining('dropped as stale replay'));
  });

  it('Test 10: after a stale session_end is dropped, attempt_open is intact and the grace window never finalizes the job', () => {
    const updatedAtMs = startGuest(service, store);
    const before = store.getBoothAttempt();

    service.onAgentEvent('session_end', JOB_ID, {}, { timestamp: updatedAtMs - 60_000 });
    vi.advanceTimersByTime(RETAKE_GRACE_MS + 1);

    expect(store.getBoothAttempt()).toEqual(before);
    expect(store.getBoothCurrentJobId()).toBe(JOB_ID);
    expect(store.getJob(JOB_ID)?.status).toBe('in_progress');
  });

  it('Test 11 (premise, REAL LocalStore): setBoothCurrentJob moves updated_at; openBoothAttempt/closeBoothAttempt do not', () => {
    vi.setSystemTime(new Date('2026-10-06T10:00:00.000Z'));
    store.setBoothBusy(JOB_ID);
    const afterBusy = store.getBoothStateDetailed().updated_at;
    expect(afterBusy).toBe('2026-10-06T10:00:00.000Z');

    vi.setSystemTime(new Date('2026-10-06T10:00:30.000Z'));
    store.openBoothAttempt();
    expect(store.getBoothStateDetailed().updated_at).toBe(afterBusy);
    store.closeBoothAttempt();
    expect(store.getBoothStateDetailed().updated_at).toBe(afterBusy);
    store.openBoothAttempt(); // retake
    expect(store.getBoothStateDetailed().updated_at).toBe(afterBusy);

    vi.setSystemTime(new Date('2026-10-06T10:01:00.000Z'));
    store.setBoothCurrentJob(JOB_ID);
    expect(store.getBoothStateDetailed().updated_at).toBe('2026-10-06T10:01:00.000Z');
    expect(store.getBoothStateDetailed().updated_at).not.toBe(afterBusy);
  });

  it('Test 14 (retake): an old copy of attempt 1\'s session_end does not close attempt 2', () => {
    // This is the case a jobId exemption would let through: attempt 1's
    // session_end carries the SAME jobId as the job now bound, and attempt 2 is
    // open. Only the booth-clock mark (attempt 2's session_start is newer than
    // that copy) tells them apart.
    store.enqueueJob({ id: JOB_ID, queued_at: Date.now() });
    store.setBoothBusy(JOB_ID);
    const warnSpy = vi.spyOn(queueLogger, 'warn');
    const t0 = Date.now();

    service.onAgentEvent('session_start', JOB_ID, {}, { timestamp: t0 });
    service.onAgentEvent('session_end', JOB_ID, {}, { timestamp: t0 + 30_000 });
    expect(store.getBoothAttempt()).toEqual({ attemptOpen: false, attemptNo: 1 });

    service.onAgentEvent('session_start', JOB_ID, {}, { timestamp: t0 + 60_000 });
    expect(store.getBoothAttempt()).toEqual({ attemptOpen: true, attemptNo: 2 });

    service.onAgentEvent('session_end', JOB_ID, {}, { timestamp: t0 + 30_000 });

    expect(store.getBoothAttempt()).toEqual({ attemptOpen: true, attemptNo: 2 });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('ref=attempt_start'));
  });

  it('Test 15 (no mark): the updated_at fall-back applies a fresh session_end and drops a stale one', () => {
    const updatedAtMs = startGuest(service, store); // session_start WITHOUT meta: no mark
    const warnSpy = vi.spyOn(queueLogger, 'warn');

    service.onAgentEvent('session_end', JOB_ID, {}, { timestamp: updatedAtMs + 30_000 });
    expect(store.getBoothAttempt()).toEqual({ attemptOpen: false, attemptNo: 1 });
    expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining('dropped as stale replay'));

    // Sibling case on the same store: reopen the attempt, then a stale one.
    store.openBoothAttempt();
    service.onAgentEvent('session_end', JOB_ID, {}, { timestamp: updatedAtMs - 60_000 });
    expect(store.getBoothAttempt().attemptOpen).toBe(true);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('ref=booth_updated_at'));
  });

  it('Test 16: an IGNORED session_start does not move the mark, so a stale session_end is still dropped', () => {
    store.enqueueJob({ id: JOB_ID, queued_at: Date.now() });
    store.setBoothBusy(JOB_ID);
    const warnSpy = vi.spyOn(queueLogger, 'warn');
    const now = Date.now();

    service.onAgentEvent('session_start', JOB_ID, {}, { timestamp: now });
    expect(store.getBoothAttempt()).toEqual({ attemptOpen: true, attemptNo: 1 });

    // Another guest's session_start, 10 minutes old, refused by the binding.
    service.onAgentEvent('session_start', 'OTHER-GUEST', {}, { timestamp: now - 600_000 });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('booth is bound to'));
    expect(store.getBoothAttempt()).toEqual({ attemptOpen: true, attemptNo: 1 });

    // If the ignored session_start had dragged the mark back to now-10min,
    // this 5-minute-old session_end would be newer than the mark and close
    // the current guest: M1 re-opened.
    service.onAgentEvent('session_end', 'OTHER-GUEST', {}, { timestamp: now - 300_000 });

    expect(store.getBoothAttempt()).toEqual({ attemptOpen: true, attemptNo: 1 });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('dropped as stale replay'));
  });

  it('Test 17: a session_start WITHOUT a timestamp clears the mark left by the previous guest', () => {
    store.enqueueJob({ id: JOB_ID, queued_at: Date.now() });
    store.setBoothBusy(JOB_ID);
    const warnSpy = vi.spyOn(queueLogger, 'warn');
    const t0 = Date.now() - 600_000;

    service.onAgentEvent('session_start', JOB_ID, {}, { timestamp: t0 }); // sets the mark to t0
    service.onAgentEvent('session_end', JOB_ID, {}, { timestamp: t0 + 30_000 });
    expect(store.getBoothAttempt()).toEqual({ attemptOpen: false, attemptNo: 1 });

    // The booth is released and a second guest is dispatched.
    store.setBoothIdle();
    store.enqueueJob({ id: 'STALE0002', queued_at: Date.now() });
    store.setBoothBusy('STALE0002');
    service.onAgentEvent('session_start', 'STALE0002', {}); // no meta: must clear the mark
    expect(store.getBoothAttempt()).toEqual({ attemptOpen: true, attemptNo: 1 });
    const updatedAtMs = Date.parse(store.getBoothStateDetailed().updated_at);

    service.onAgentEvent('session_end', 'STALE0002', {}, { timestamp: updatedAtMs - 60_000 });

    // A surviving mark (t0, ten minutes ago) would make this look fresh.
    expect(store.getBoothAttempt()).toEqual({ attemptOpen: true, attemptNo: 1 });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('ref=booth_updated_at'));
  });
});

// A plain-object store with NO getBoothStateDetailed — the shape 8 of the 19
// test files that call onAgentEvent use. `tsc` cannot see a missing method
// here because tsconfig only includes src/**, so this is the only gate.
function buildPlainStore() {
  let booth = 'BUSY';
  let currentJobId: string | undefined = JOB_ID;
  let attemptOpen = true;
  let attemptNo = 1;
  const pendingPrint = createPendingPrintRegistry();
  const store = {
    getBoothState: () => booth,
    getBoothCurrentJobId: () => currentJobId,
    setBoothIdle: () => { booth = 'IDLE'; currentJobId = undefined; attemptOpen = false; attemptNo = 0; },
    getBoothAttempt: () => ({ attemptOpen, attemptNo }),
    closeBoothAttempt: () => { attemptOpen = false; },
    getJob: (id: string) => ({ id, status: 'in_progress' }),
    ...pendingPrint.registry,
    requeueWithRetry: vi.fn(),
    requeueNoRetry: vi.fn(),
    failJob: vi.fn(),
    ...NO_PHOTO_SWEEP_STUB,
  } as unknown as LocalStore;
  return store;
}

describe('AGT-09 — the store is read only after timestamp is confirmed a finite number', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

  function newService(store: LocalStore): QueueService {
    const service = new QueueService(store, QUEUE_CONFIG);
    service.bindIsAgentOnline(() => true);
    service.bindSendCommand(() => {});
    service.bindAnnouncement(() => {});
    return service;
  }

  it('Test 4: onAgentEvent(session_end) with no meta does not throw on a store without getBoothStateDetailed', () => {
    const store = buildPlainStore();
    const service = newService(store);

    expect(() => service.onAgentEvent('session_end', JOB_ID, {})).not.toThrow();
    expect(store.getBoothAttempt().attemptOpen).toBe(false); // sessionEnded() ran
    service.stop();
  });

  it('Test 4b: meta present but without a timestamp key is the same as no meta', () => {
    const store = buildPlainStore();
    const service = newService(store);

    expect(() => service.onAgentEvent('session_end', JOB_ID, {}, {})).not.toThrow();
    expect(() => service.onAgentEvent('session_end', JOB_ID, {}, { timestamp: undefined })).not.toThrow();
    service.stop();
  });

  it.each([
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['-Infinity', Number.NEGATIVE_INFINITY],
    ['a string', '123' as unknown as number],
  ])('Test 5: timestamp = %s is not clamped and does not touch the store', (_label, bad) => {
    const store = buildPlainStore();
    const service = newService(store);
    const warnSpy = vi.spyOn(queueLogger, 'warn');

    expect(() => service.onAgentEvent('session_end', JOB_ID, {}, { timestamp: bad })).not.toThrow();

    expect(store.getBoothAttempt().attemptOpen).toBe(false); // behaved as if absent: sessionEnded() ran
    expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining('dropped as stale replay'));
    service.stop();
  });
});
