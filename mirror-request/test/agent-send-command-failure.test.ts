import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { WebSocket } from 'ws';
import { AgentServer } from '../src/agent/agentServer';
import logger from '../src/logging/logger';
import { QueueService, queueLogger } from '../src/queue/queueService';
import { LocalStore } from '../src/state/localStore';
import { createPendingPrintRegistry } from './helpers/pendingPrintRegistry';
import { NO_PHOTO_SWEEP_STUB } from './helpers/noPhotoSweep';

// AGT-10 (18-03). Two layers, because the claim has two halves and only one of
// them can be faked.
//
//   Transport (real `ws` client, real AgentServer, a real socket destroyed with
//   _socket.destroy()): ws.send's callback is NEVER synchronous, and after
//   socket.destroy() readyState is still OPEN when send() is called. A
//   hand-rolled fake that invoked the callback synchronously would be green and
//   prove nothing, because the real callback cannot arrive that way (D-05).
//
//   Queue (hand-built store, fake timers): the late-failure method, its guard,
//   and clearBusyTimer(). Never the module's store-less factory and never an argument-less
//   constructor — both open the PRODUCTION database.

const CONFIG = { SESSION_TIMEOUT_MS: 30_000, NEXT_GUEST_COUNTDOWN_MS: 5_000, SESSION_MAX_RETRIES: 2 };
const PAYLOAD = { type: 'command', action: 'start_session', jobId: 'job-a', mode: 'single' };

describe('AgentServer.sendCommand — real ws write failure (AGT-10 transport)', () => {
  let dir: string;
  let server: http.Server;
  let agentServer: AgentServer;
  let store: LocalStore;
  let client: WebSocket;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-send-command-failure-'));
    store = new LocalStore(path.join(dir, 'store.db'));
    server = http.createServer();
    agentServer = new AgentServer({ store });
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
    client?.close();
    agentServer?.stop();
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    store?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // `_socket` is a private property of ws. If a later ws renames it this must
  // say UNOBSERVABLE rather than die on a TypeError: a test that cannot observe
  // is not evidence, and a red TypeError would read as a regression.
  function serverSideSocket(): { destroy: () => void } {
    const conn = (agentServer as unknown as {
      agentConn?: { ws?: { _socket?: { destroy?: unknown } } } | null;
    }).agentConn;
    const sock = conn?.ws?._socket;
    if (!sock || typeof sock.destroy !== 'function') {
      expect.fail('UNOBSERVABLE: could not reach the server-side ws socket (ws._socket) — this gate observes nothing');
    }
    return sock as { destroy: () => void };
  }

  it('Test 1: a destroyed socket reports the write failure to onWriteFailed exactly once, with ERR_STREAM_DESTROYED', async () => {
    const spy = vi.fn();
    serverSideSocket().destroy();

    agentServer.sendCommand(PAYLOAD, spy);
    await vi.waitFor(() => expect(spy).toHaveBeenCalled(), { timeout: 2000 });
    await new Promise((r) => setTimeout(r, 50)); // room for a wrongful second call

    expect(spy).toHaveBeenCalledTimes(1);
    const err = spy.mock.calls[0][0] as NodeJS.ErrnoException;
    expect(err).toBeInstanceOf(Error);
    expect(err.code).toBe('ERR_STREAM_DESTROYED');
  });

  it('Test 2: a good send never reports an error, and the client receives exactly one command frame', async () => {
    const spy = vi.fn();
    const frames: Array<Record<string, unknown>> = [];
    client.on('message', (raw) => frames.push(JSON.parse(raw.toString())));

    expect(agentServer.sendCommand(PAYLOAD, spy)).toBe(true);
    await vi.waitFor(() => expect(frames.length).toBeGreaterThan(0), { timeout: 2000 });
    await new Promise((r) => setTimeout(r, 50));

    expect(spy).not.toHaveBeenCalled();
    const commands = frames.filter((f) => f.type === 'command');
    expect(commands).toHaveLength(1);
    expect(commands[0]).toMatchObject({ action: 'start_session', jobId: 'job-a' });
  });

  it('Test 3: the callback is asynchronous — not called yet when sendCommand returns, so the boolean cannot carry it', async () => {
    const spy = vi.fn();
    serverSideSocket().destroy();

    const returned = agentServer.sendCommand(PAYLOAD, spy);

    // Synchronously after the call: the write has already failed in reality,
    // yet the return value is true and the callback has not run.
    expect(returned).toBe(true);
    expect(spy).not.toHaveBeenCalled();

    await new Promise((r) => setImmediate(r));
    await vi.waitFor(() => expect(spy).toHaveBeenCalled(), { timeout: 2000 });
  });

  // WR-03 (18-08). onWriteFailed runs INSIDE the ws.send callback and the real
  // handler (QueueService.onCommandWriteFailed) writes SQLite via
  // requeueNoRetry. Nothing under src has an uncaughtException handler, so a
  // throw here kills the service. Measured on the pre-fix code: vitest prints
  // `Unhandled Errors` / `Uncaught Exception` and exits rc 1 WHILE the summary
  // still reads `Tests 1 passed` -- so asserting only that the handler ran
  // would be green with the command red. The logger.error assertion is what
  // turns the swallowed-or-not question into a failing test.
  // Non-claim: the thrown Error only SIMULATES a SQLITE_BUSY message; this
  // proves "a throw from the handler is contained", not that better-sqlite3
  // throws exactly that in that situation.
  it('Test 12: a throw from onWriteFailed is contained and logged with the jobId, never left uncaught', async () => {
    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => logger);
    const handler = vi.fn(() => { throw new Error('SQLITE_BUSY: database is locked'); });
    serverSideSocket().destroy();

    agentServer.sendCommand(PAYLOAD, handler);
    await vi.waitFor(() => expect(handler).toHaveBeenCalled(), { timeout: 2000 });
    await vi.waitFor(() => expect(errorSpy).toHaveBeenCalled(), { timeout: 2000 });
    await new Promise((r) => setTimeout(r, 50)); // room for a wrongful second call

    expect(handler).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const line = String(errorSpy.mock.calls[0][0]);
    expect(line).toContain('write-failure handler threw');
    expect(line).toContain(PAYLOAD.jobId);
    expect(line).toContain('SQLITE_BUSY: database is locked');
    // ASVS V7: the command payload and the raw socket error stay out of the line.
    expect(line).not.toContain('ERR_STREAM_DESTROYED');
    expect(line).not.toContain('start_session');
  });
});

// A stateful hand-built store: just enough of LocalStore for dispatch, ack and
// the late-failure path, so assertions read the booth/job state the service
// actually left behind rather than a pile of unrelated mock calls.
function buildStore(queuedIds: string[]) {
  const jobs = new Map<string, { id: string; status: string }>(queuedIds.map((id) => [id, { id, status: 'queued' }]));
  let booth = 'IDLE';
  let currentJobId: string | undefined;
  const requeueWithRetry = vi.fn((id: string) => {
    const j = jobs.get(id);
    if (j) j.status = 'queued';
    return { retries: 1 };
  });
  const requeueNoRetry = vi.fn((id: string) => {
    const j = jobs.get(id);
    if (j) j.status = 'queued';
  });
  const failJob = vi.fn();
  const setBoothTimeout = vi.fn(() => { booth = 'IDLE'; currentJobId = undefined; });
  const store = {
    getBoothState: () => booth,
    getNextQueuedJob: () => [...jobs.values()].find((j) => j.status === 'queued'),
    setBoothState: (state: string) => { booth = state; },
    setBoothBusy: (id: string) => { booth = 'BUSY'; currentJobId = id; },
    setBoothIdle: () => { booth = 'IDLE'; currentJobId = undefined; },
    setBoothTimeout,
    setBoothCurrentJob: (id: string) => { currentJobId = id; },
    getBoothCurrentJobId: () => currentJobId,
    updateJobStatus: (id: string, status: string) => {
      const j = jobs.get(id);
      if (j) j.status = status;
    },
    getJob: (id: string) => jobs.get(id),
    getQueuedGuestSummaries: () =>
      [...jobs.values()].filter((j) => j.status === 'queued').map((j, i) => ({ jobId: j.id, name: `Guest ${j.id}`, position: i + 1 })),
    getQueueLength: () => [...jobs.values()].filter((j) => j.status === 'queued').length,
    completeJob: () => false,
    getQueuePosition: () => 1,
    getJobRegistration: () => undefined,
    requeueWithRetry,
    requeueNoRetry,
    failJob,
    ...createPendingPrintRegistry().registry,
    ...NO_PHOTO_SWEEP_STUB,
  } as unknown as LocalStore;
  return {
    store,
    requeueWithRetry,
    requeueNoRetry,
    failJob,
    setBoothTimeout,
    jobStatus: (id: string) => jobs.get(id)?.status,
    getBooth: () => booth,
    getCurrent: () => currentJobId,
  };
}

// Drives the real announce -> countdown -> dispatchJob path and returns once the
// command has gone out (sendCommand stub says true, as the real one does for a
// destroyed-but-still-OPEN socket).
function dispatchOne(ids: string[] = ['job-a']) {
  const built = buildStore(ids);
  let online = true;
  const service = new QueueService(built.store, CONFIG);
  service.bindIsAgentOnline(() => online);
  const sent: string[] = [];
  service.bindSendCommand((cmd) => { sent.push(cmd.jobId); return true; });
  service.start();
  vi.advanceTimersByTime(250); // first tick announces
  vi.advanceTimersByTime(CONFIG.NEXT_GUEST_COUNTDOWN_MS); // countdown elapses, dispatchJob runs
  expect(sent).toEqual([ids[0]]);
  expect(built.getBooth()).toBe('BUSY');
  expect(built.jobStatus(ids[0])).toBe('dispatched');
  return { ...built, service, goOffline: () => { online = false; } };
}

describe('QueueService.onCommandWriteFailed — late-failure requeue (AGT-10 queue)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('Test 4: a dispatched job is requeued with no retry charged, the booth goes IDLE, and tick runs', () => {
    vi.useFakeTimers();
    const warnSpy = vi.spyOn(queueLogger, 'warn');
    const { service, requeueNoRetry, requeueWithRetry, getBooth, jobStatus, goOffline } = dispatchOne();
    goOffline(); // a destroyed socket means the Agent is gone by the next tick

    service.onCommandWriteFailed('job-a', new Error('Cannot call write after a stream was destroyed'));

    expect(requeueNoRetry).toHaveBeenCalledTimes(1);
    expect(requeueNoRetry).toHaveBeenCalledWith('job-a');
    expect(requeueWithRetry).not.toHaveBeenCalled();
    expect(getBooth()).toBe('IDLE');
    expect(jobStatus('job-a')).toBe('queued');
    // tick() ran and saw the requeued job: its offline-skip line names it.
    const lines = warnSpy.mock.calls.map((c) => String(c[0]));
    expect(lines.some((l) => l.includes('Skipping dispatch: Agent not connected (job job-a stays queued)'))).toBe(true);
    expect(lines.some((l) => l.includes('job-a') && l.includes('socket write error') && l.includes('no retry charged'))).toBe(true);

    service.stop();
  });

  it('Test 5: the busy timer is cleared — SESSION_TIMEOUT_MS later no retry is spent on the requeued job', () => {
    vi.useFakeTimers();
    const { service, requeueNoRetry, requeueWithRetry, setBoothTimeout, goOffline } = dispatchOne();
    goOffline();

    service.onCommandWriteFailed('job-a', new Error('write failed'));
    expect(requeueNoRetry).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(CONFIG.SESSION_TIMEOUT_MS + 1);

    expect(requeueWithRetry).not.toHaveBeenCalled();
    expect(setBoothTimeout).not.toHaveBeenCalled();

    service.stop();
  });

  it('Test 6: a callback that arrives AFTER a successful ack does nothing to the guest who is now capturing', () => {
    vi.useFakeTimers();
    const warnSpy = vi.spyOn(queueLogger, 'warn');
    const { service, requeueNoRetry, requeueWithRetry, getBooth, getCurrent, jobStatus } = dispatchOne();
    service.onAgentAck('job-a', true); // the Agent acked; the job is in_progress now

    service.onCommandWriteFailed('job-a', new Error('write failed late'));

    expect(requeueNoRetry).not.toHaveBeenCalled();
    expect(requeueWithRetry).not.toHaveBeenCalled();
    expect(getBooth()).toBe('BUSY');
    expect(getCurrent()).toBe('job-a');
    expect(jobStatus('job-a')).toBe('in_progress');
    const lines = warnSpy.mock.calls.map((c) => String(c[0]));
    expect(lines.some((l) => l.includes('job-a') && l.includes('arrived late'))).toBe(true);

    service.stop();
  });

  it('Test 7: when the booth is already bound to a different job, neither job is touched', () => {
    vi.useFakeTimers();
    const warnSpy = vi.spyOn(queueLogger, 'warn');
    const { service, store, requeueNoRetry, getBooth, getCurrent, jobStatus } = dispatchOne(['job-a', 'job-b']);
    store.setBoothCurrentJob('job-b'); // job-a is still 'dispatched', but the booth no longer points at it

    service.onCommandWriteFailed('job-a', new Error('write failed late'));

    expect(requeueNoRetry).not.toHaveBeenCalled();
    expect(getBooth()).toBe('BUSY');
    expect(getCurrent()).toBe('job-b');
    expect(jobStatus('job-a')).toBe('dispatched');
    expect(jobStatus('job-b')).toBe('queued');
    const lines = warnSpy.mock.calls.map((c) => String(c[0]));
    expect(lines.some((l) => l.includes('job-a') && l.includes('arrived late'))).toBe(true);

    service.stop();
  });

  it('Test 8: reporting the same failure twice requeues once and spends no retry either time', () => {
    vi.useFakeTimers();
    const warnSpy = vi.spyOn(queueLogger, 'warn');
    const { service, requeueNoRetry, requeueWithRetry, goOffline } = dispatchOne();
    goOffline();

    service.onCommandWriteFailed('job-a', new Error('first'));
    const warnsAfterFirst = warnSpy.mock.calls.length;
    service.onCommandWriteFailed('job-a', new Error('second'));

    expect(requeueNoRetry).toHaveBeenCalledTimes(1);
    expect(requeueWithRetry).not.toHaveBeenCalled();
    expect(warnSpy.mock.calls.length).toBeGreaterThan(warnsAfterFirst); // the second call logged why it did nothing

    service.stop();
  });

  it('Test 9: a jobId that was never dispatched does not throw and does nothing', () => {
    vi.useFakeTimers();
    const warnSpy = vi.spyOn(queueLogger, 'warn');
    const { service, requeueNoRetry, getBooth, getCurrent } = dispatchOne();

    expect(() => service.onCommandWriteFailed('job-never', new Error('no such job'))).not.toThrow();

    expect(requeueNoRetry).not.toHaveBeenCalled();
    expect(getBooth()).toBe('BUSY');
    expect(getCurrent()).toBe('job-a');
    expect(warnSpy.mock.calls.some((c) => String(c[0]).includes('job-never'))).toBe(true);

    service.stop();
  });

  // D11-09: no silent return. Every case in which the method declines to act
  // must leave a line, and that line carries the jobId and never the payload.
  it.each([
    ['after an ack', (d: ReturnType<typeof dispatchOne>) => { d.service.onAgentAck('job-a', true); return 'job-a'; }],
    ['booth bound elsewhere', (d: ReturnType<typeof dispatchOne>) => { d.store.setBoothCurrentJob('job-b'); return 'job-a'; }],
    ['second report', (d: ReturnType<typeof dispatchOne>) => { d.goOffline(); d.service.onCommandWriteFailed('job-a', new Error('first')); return 'job-a'; }],
    ['unknown job', () => 'job-never'],
  ])('Test 10: declining to act is never silent (%s)', (_label, arrange) => {
    vi.useFakeTimers();
    const d = dispatchOne(['job-a', 'job-b']);
    const target = arrange(d);
    const warnSpy = vi.spyOn(queueLogger, 'warn');
    const infoSpy = vi.spyOn(queueLogger, 'info');
    const errorSpy = vi.spyOn(queueLogger, 'error');
    const requeuesBefore = d.requeueNoRetry.mock.calls.length;

    d.service.onCommandWriteFailed(target, new Error('write failed late'));

    expect(d.requeueNoRetry.mock.calls.length).toBe(requeuesBefore); // it declined
    const lines = [...warnSpy.mock.calls, ...infoSpy.mock.calls, ...errorSpy.mock.calls].map((c) => String(c[0]));
    const mine = lines.filter((l) => l.includes(target));
    expect(mine.length).toBeGreaterThanOrEqual(1);
    expect(mine.every((l) => !l.includes('start_session'))).toBe(true); // jobId and err.message only, never the payload

    d.service.stop();
  });

  it('Test 11: a normal dispatch is untouched — no error is reported and the busy timer still runs its watchdog', () => {
    vi.useFakeTimers();
    const { service, requeueNoRetry, requeueWithRetry, setBoothTimeout, jobStatus, getBooth } = dispatchOne();

    // Nothing reports a failure. The job is dispatched and the booth is busy.
    expect(jobStatus('job-a')).toBe('dispatched');
    expect(getBooth()).toBe('BUSY');
    expect(requeueNoRetry).not.toHaveBeenCalled();

    // The opposite direction of Test 5: with no late failure the watchdog MUST
    // still fire, or a misplaced clearBusyTimer() has silently disarmed it.
    vi.advanceTimersByTime(CONFIG.SESSION_TIMEOUT_MS + 1);

    expect(setBoothTimeout).toHaveBeenCalledTimes(1);
    expect(requeueWithRetry).toHaveBeenCalledTimes(1);
    expect(requeueWithRetry).toHaveBeenCalledWith('job-a');

    service.stop();
  });
});

describe('closure composed exactly as the store-less factory in queueService.ts wires it — real ws write failure to requeueNoRetry (AGT-10 end to end)', () => {
  let dir: string;
  let server: http.Server;
  let agentServer: AgentServer;
  let wsStore: LocalStore;
  let client: WebSocket;
  let service: QueueService | undefined;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-send-command-failure-e2e-'));
    wsStore = new LocalStore(path.join(dir, 'store.db'));
    server = http.createServer();
    agentServer = new AgentServer({ store: wsStore });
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
    service?.stop();
    client?.close();
    agentServer?.stop();
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    wsStore?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('Test 1b: dispatchJob over a real destroyed socket ends in requeueNoRetry, not a retry', async () => {
    const built = buildStore(['job-a']);
    service = new QueueService(built.store, { ...CONFIG, NEXT_GUEST_COUNTDOWN_MS: 600_000 });
    service.bindIsAgentOnline(() => true);
    // The same closure the factory builds: the second argument is the line
    // that carries a real ws write error to the queue.
    service.bindSendCommand((cmd) => agentServer.sendCommand(
      { type: cmd.type, action: cmd.action, jobId: cmd.jobId, mode: cmd.mode },
      (err) => service!.onCommandWriteFailed(cmd.jobId, err),
    ));

    const conn = (agentServer as unknown as { agentConn?: { ws?: { _socket?: { destroy?: unknown } } } | null }).agentConn;
    const sock = conn?.ws?._socket;
    if (!sock || typeof sock.destroy !== 'function') {
      expect.fail('UNOBSERVABLE: could not reach the server-side ws socket (ws._socket) — this gate observes nothing');
    }
    (sock as { destroy: () => void }).destroy();

    // dispatchJob is private; calling it directly keeps the destroy and the send
    // in the same tick, which is the window the real failure lives in.
    (service as unknown as { dispatchJob(job: { id: string }): void }).dispatchJob({ id: 'job-a' });
    expect(built.jobStatus('job-a')).toBe('dispatched');
    expect(built.requeueNoRetry).not.toHaveBeenCalled(); // asynchronous: nothing yet

    await vi.waitFor(() => expect(built.requeueNoRetry).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(built.requeueNoRetry).toHaveBeenCalledWith('job-a');
    expect(built.requeueWithRetry).not.toHaveBeenCalled();
    expect(built.jobStatus('job-a')).toBe('queued');
  });
});
