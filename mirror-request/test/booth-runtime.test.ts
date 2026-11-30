import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalStore } from '../src/state/localStore';
import type { AgentChannel } from '../src/agent/agentServer';

// Wraps the real factory so a test can see which store every runtime queue was built on.
vi.mock('../src/queue/queueService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/queue/queueService')>();
  return { ...actual, createQueueService: vi.fn(actual.createQueueService) };
});

import { createQueueService, PENDING_PRINT_EXPIRY_MS } from '../src/queue/queueService';
import { BoothRuntime, defaultBoothQueue, legacyTokenDrifted } from '../src/booth/boothRuntime';

type Ack = (jobId: string, ok: boolean, err?: string) => void;
type Ev = (type: string, jobId?: string, payload?: Record<string, unknown>) => unknown;

interface FakeChannel extends AgentChannel {
  online: boolean;
  sent: Array<{ jobId: string }>;
  ack: Ack | null;
  event: Ev | null;
  config: (() => Record<string, unknown> | undefined) | null;
  onDisconnect: (() => void) | null;
}

function fakeChannel(): FakeChannel {
  const c: FakeChannel = {
    online: true,
    sent: [],
    ack: null,
    event: null,
    config: null,
    onDisconnect: null,
    disconnect() { c.onDisconnect?.(); },
    sendCommand(p) { c.sent.push(p); return true; },
    sendEvent() { return true; },
    isAgentOnline() { return c.online; },
    registerAckHandler(fn) { c.ack = fn; },
    registerEventHandler(fn) { c.event = fn; },
    registerDisconnectHandler(fn) { c.onDisconnect = fn; },
    registerConfigRequestHandler(fn) { c.config = fn; },
    clearHandlers() { c.ack = null; c.event = null; c.onDisconnect = null; },
  };
  return c;
}

const cleanups: Array<() => void> = [];
let store: LocalStore;
let channels: Map<string, FakeChannel>;
let runtime: BoothRuntime | undefined;

function makeStore(): LocalStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'booth-runtime-'));
  const s = new LocalStore(path.join(dir, 'store.sqlite'));
  cleanups.push(() => { s.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return s;
}

const agentServer = { channel: (id: string): AgentChannel => ch(id) };
function ch(id: string): FakeChannel {
  let c = channels.get(id);
  if (!c) { c = fakeChannel(); channels.set(id, c); }
  return c;
}

function newRuntime(): BoothRuntime {
  runtime = new BoothRuntime({ store, agentServer });
  return runtime;
}

function openEvent(name: string): string {
  const { id } = store.createEvent({ name });
  store.openEvent(id, Date.now() - 1000);
  return id;
}

function booth(name: string, eventId: string | null): string {
  const { id } = store.createBooth(name);
  store.attachBooth(id, eventId);
  return id;
}

function addJob(id: string, eventId: string | null): void {
  store.ingestRegistration({
    id, name: `Guest ${id}`, email: `${id}@example.invalid`, phone: '', mode: 'print',
    registered_at: '2026-11-30 10:00:00.000000', received_at: Date.now(), queued_at: Date.now(),
  });
  (store as unknown as { db: { prepare: (s: string) => { run: (...p: unknown[]) => void } } }).db
    .prepare('UPDATE queue_job SET event_id = ? WHERE id = ?').run(eventId, id);
}

const status = (jobId: string): string | undefined => store.getJob(jobId)?.status;
const advance = (ms: number): void => { vi.advanceTimersByTime(ms); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.mocked(createQueueService).mockClear();
  store = makeStore();
  channels = new Map();
});

afterEach(() => {
  runtime?.stop();
  runtime = undefined;
  vi.useRealTimers();
  while (cleanups.length) cleanups.pop()!();
});

describe('BoothRuntime', () => {
  it('each attached booth gets its own running queue', () => {
    const ea = openEvent('A');
    const eb = openEvent('B');
    const a = booth('Booth A', ea);
    const b = booth('Booth B', eb);
    const c = booth('Booth C', null);
    newRuntime().start();

    const all = runtime!.all();
    expect(all.map((r) => r.boothId).sort()).toEqual([a, b].sort());
    expect(runtime!.forEvent(ea)?.boothId).toBe(a);
    expect(runtime!.forEvent(eb)?.boothId).toBe(b);
    expect(runtime!.forEvent(ea)?.queue).not.toBe(runtime!.forEvent(eb)?.queue);
    // An unattached booth: online-able, config answered, but nobody takes its acks/events.
    expect(ch(c).event).toBeNull();
    expect(ch(c).ack).toBeNull();
    expect(ch(c).config).not.toBeNull();
  });

  it('an agent asking for config gets its own booth\'s config', () => {
    const a = booth('Booth A', openEvent('A'));
    const b = booth('Booth B', null);
    store.forBooth(a, null).saveAgentConfig({ logLevel: 'debug' });
    newRuntime().start();

    expect(ch(a).config?.()).toMatchObject({ logLevel: 'debug' });
    expect(ch(b).config?.()).toMatchObject({ logLevel: 'info' });
  });

  it('booth A busy does not block booth B\'s dispatch', () => {
    const ea = openEvent('A');
    const eb = openEvent('B');
    const a = booth('Booth A', ea);
    const b = booth('Booth B', eb);
    addJob('a1', ea);
    addJob('a2', ea);
    newRuntime().start();
    advance(11_000);
    expect(ch(a).sent.map((s) => s.jobId)).toEqual(['a1']);

    addJob('b1', eb);
    advance(11_000);
    expect(ch(b).sent.map((s) => s.jobId)).toEqual(['b1']);
    expect(ch(a).sent.map((s) => s.jobId)).toEqual(['a1']); // still busy with a1
    expect(status('a2')).toBe('queued');
  });

  it('an event from booth A carrying a job of booth B is dropped and B is unchanged', () => {
    const ea = openEvent('A');
    const eb = openEvent('B');
    const a = booth('Booth A', ea);
    const b = booth('Booth B', eb);
    addJob('b1', eb);
    newRuntime().start();
    advance(11_000);
    expect(ch(b).sent.map((s) => s.jobId)).toEqual(['b1']);
    const before = store.getJob('b1');
    const boothBBefore = store.forBooth(b, eb).getBoothStateDetailed();

    ch(a).ack?.('b1', true);
    ch(a).event?.('session_start', 'b1', {});
    ch(a).event?.('session_end', 'b1', {});

    expect(store.getJob('b1')).toEqual(before);
    expect(store.forBooth(b, eb).getBoothStateDetailed()).toEqual(boothBBefore);
    expect(store.forBooth(a, ea).getBoothState()).toBe('IDLE');
  });

  it('detaching a busy booth lets its session finish and dispatches nothing new', () => {
    const ea = openEvent('A');
    const a = booth('Booth A', ea);
    addJob('a1', ea);
    addJob('a2', ea);
    newRuntime().start();
    advance(11_000);
    expect(ch(a).sent.map((s) => s.jobId)).toEqual(['a1']);

    store.attachBooth(a, null);
    runtime!.refresh();
    // Still draining: the running session's events still reach its queue.
    expect(ch(a).event).not.toBeNull();
    ch(a).ack?.('a1', true);
    expect(status('a1')).not.toBe('dispatched');

    store.forBooth(a, ea).setBoothIdle(); // the session ends
    advance(15_000);
    expect(ch(a).sent.map((s) => s.jobId)).toEqual(['a1']);
    expect(status('a2')).toBe('queued');
    expect(runtime!.forEvent(ea)).toBeUndefined();
    // Retired: only a late upload/printing/ack of its jobs is still taken; a session frame is declined.
    expect(ch(a).event?.('session_start', 'a2', {})).toBe(false);
  });

  it('re-attaching a busy booth starts the new event\'s queue only after the old session drains', () => {
    const ea = openEvent('A');
    const eb = openEvent('B');
    const a = booth('Booth A', ea);
    addJob('a1', ea);
    addJob('b1', eb);
    newRuntime().start();
    advance(11_000);
    expect(ch(a).sent.map((s) => s.jobId)).toEqual(['a1']);

    store.attachBooth(a, eb);
    runtime!.refresh();
    advance(11_000);
    expect(runtime!.forEvent(eb)).toBeUndefined();
    expect(ch(a).sent.map((s) => s.jobId)).toEqual(['a1']);

    store.forBooth(a, ea).setBoothIdle();
    advance(1_000);
    const next = runtime!.forEvent(eb);
    expect(next?.boothId).toBe(a);
    expect(next?.store.getBoothCurrentJobId()).toBeUndefined();
    advance(11_000);
    expect(ch(a).sent.map((s) => s.jobId)).toEqual(['a1', 'b1']);
  });

  it('a closed event keeps its queue but calls nobody until reopened', () => {
    const ea = openEvent('A');
    const a = booth('Booth A', ea);
    addJob('a1', ea);
    store.closeEvent(ea);
    newRuntime().start();
    advance(11_000);
    expect(runtime!.forEvent(ea)?.boothId).toBe(a);
    expect(ch(a).sent).toEqual([]);

    store.openEvent(ea);
    runtime!.refresh();
    advance(11_000);
    expect(ch(a).sent.map((s) => s.jobId)).toEqual(['a1']);
  });

  it('restart: B BUSY and A IDLE are restored per booth', () => {
    const ea = openEvent('A');
    const eb = openEvent('B');
    const a = booth('Booth A', ea);
    const b = booth('Booth B', eb);
    addJob('b1', eb);
    newRuntime().start();
    advance(11_000);
    expect(ch(b).sent.map((s) => s.jobId)).toEqual(['b1']);
    runtime!.stop();

    newRuntime().start();
    expect(store.forBooth(b, eb).getBoothState()).toBe('BUSY');
    expect(store.forBooth(b, eb).getBoothCurrentJobId()).toBe('b1');
    expect(status('b1')).toBe('dispatched');
    expect(store.forBooth(a, ea).getBoothState()).toBe('IDLE');
  });

  it('restart after a mid-session re-attach drains on the old event, never the new one', () => {
    const eb = openEvent('B');
    const ec = openEvent('C');
    const b = booth('Booth B', eb);
    addJob('b1', eb);
    addJob('c1', ec);
    newRuntime().start();
    advance(11_000);
    runtime!.stop();
    store.attachBooth(b, ec);

    newRuntime().start();
    expect(runtime!.forEvent(ec)).toBeUndefined();
    expect(runtime!.forJob('b1')?.boothId).toBe(b);
    expect(status('b1')).toBe('dispatched');
    advance(11_000);
    expect(status('c1')).toBe('queued');
  });

  it('no runtime is ever built on the root store', () => {
    booth('Booth A', openEvent('A'));
    booth('Booth B', openEvent('B'));
    booth('Booth C', null);
    newRuntime().start();
    runtime!.refresh();

    const calls = vi.mocked(createQueueService).mock.calls;
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      const s = call[2] as unknown as { eventId: string | null };
      expect(s).not.toBe(store);
      expect(s.eventId).not.toBeNull();
    }
  });

  it('forJob finds the runtime of the job\'s event, undefined for an event with no booth', () => {
    const ea = openEvent('A');
    const ex = openEvent('X');
    const a = booth('Booth A', ea);
    addJob('a1', ea);
    addJob('x1', ex);
    newRuntime().start();
    expect(runtime!.forJob('a1')?.boothId).toBe(a);
    expect(runtime!.forJob('x1')).toBeUndefined();
    expect(runtime!.forJob('nope')).toBeUndefined();
  });

  it('defaultBoothQueue reads the default booth and is neutral when it has no queue', () => {
    store.ensureDefaultBooth('legacy-token');
    newRuntime().start();
    const q = defaultBoothQueue(runtime!);
    expect(q.getQueueLength()).toBe(0);
    expect(q.getAnnouncement()).toBeNull();
    expect(q.getBoothFault()).toBeUndefined();
    expect(q.releaseForOperator('x')).toBe('wrong_job');

    const ea = openEvent('A');
    store.attachBooth('default', ea);
    addJob('a1', ea);
    runtime!.refresh();
    expect(q.getQueueLength()).toBe(1);
  });

  it('legacyTokenDrifted is true only when the default booth no longer matches AGENT_WS_TOKEN', () => {
    expect(legacyTokenDrifted(store, 'tok')).toBe(false); // no default booth
    store.ensureDefaultBooth('tok');
    expect(legacyTokenDrifted(store, 'tok')).toBe(false);
    expect(legacyTokenDrifted(store, '')).toBe(false);
    expect(legacyTokenDrifted(store, 'tok-changed')).toBe(true);
  });

  it('a booth moved away and back before its session ends keeps calling its event\'s guests', () => {
    const ea = openEvent('A');
    const eb = openEvent('B');
    const a = booth('Booth A', ea);
    addJob('a1', ea);
    addJob('a2', ea);
    newRuntime().start();
    advance(11_000);
    expect(ch(a).sent.map((s) => s.jobId)).toEqual(['a1']);

    store.attachBooth(a, eb);
    runtime!.refresh();
    store.attachBooth(a, ea);
    runtime!.refresh();
    store.forBooth(a, ea).setBoothIdle(); // the session ends
    advance(11_000);
    expect(ch(a).sent.map((s) => s.jobId)).toEqual(['a1', 'a2']);
  });

  it('one queue per event: a booth attached to an event another booth is draining waits for the drain', () => {
    const ea = openEvent('A');
    const eb = openEvent('B');
    const x = booth('Booth X', ea);
    addJob('a1', ea);
    newRuntime().start();
    advance(11_000);
    expect(ch(x).sent.map((s) => s.jobId)).toEqual(['a1']);

    store.attachBooth(x, eb);
    const y = booth('Booth Y', ea);
    runtime!.refresh();
    advance(11_000);
    expect(runtime!.forEvent(ea)?.boothId).toBe(x);
    expect(ch(y).event).toBeNull();
    expect(ch(y).sent).toEqual([]);
    expect(status('a1')).toBe('dispatched'); // Y's recovery never swept X's guest

    ch(x).onDisconnect?.(); // before session_start: X's own guest goes back in line
    expect(status('a1')).toBe('queued');
    advance(1_000);
    expect(runtime!.forEvent(ea)?.boothId).toBe(y);
    advance(11_000);
    expect(ch(y).sent.map((s) => s.jobId)).toEqual(['a1']);

    ch(x).onDisconnect?.(); // X, now on B, dropping again never touches Y's guest
    expect(status('a1')).toBe('dispatched');
  });

  const upload = { param3: 'print', param2: 'https://share.example/i/a1' };
  function drainedWithOpenSlot(nextEvent: string | null): { x: string; ea: string } {
    const ea = openEvent('A');
    const x = booth('Booth X', ea);
    addJob('a1', ea);
    newRuntime().start();
    advance(11_000);
    expect(ch(x).sent.map((s) => s.jobId)).toEqual(['a1']);
    store.forBooth(x, ea).openOrOverwritePendingPrint({
      jobId: 'a1', compositePath: 'C:\\dslrBooth\\A\\Prints\\a1.jpg', attemptNo: 1,
      openedAt: Date.now(), expiresAt: Date.now() + PENDING_PRINT_EXPIRY_MS,
    });
    store.attachBooth(x, nextEvent);
    runtime!.refresh();
    store.forBooth(x, ea).setBoothIdle(); // the session ends; the print upload trails it
    advance(1_000);
    expect(runtime!.forEvent(ea)).toBeUndefined();
    return { x, ea };
  }

  it('a late print upload for the old event still reaches its job after the handover', () => {
    const eb = openEvent('B');
    const { x } = drainedWithOpenSlot(eb);
    expect(runtime!.forEvent(eb)?.boothId).toBe(x);

    expect(ch(x).event?.('file_upload', 'a1', upload)).not.toBe(false);
    expect(store.getPendingPrint('a1')?.photoUrl).toBe(upload.param2);
  });

  it('a late frame past the late window, or for any other event\'s job, is left unhandled so it is not acked', () => {
    const ec = openEvent('C');
    addJob('c1', ec);
    const { x } = drainedWithOpenSlot(null);
    expect(ch(x).event?.('file_upload', 'c1', upload)).toBe(false);
    expect(ch(x).event?.('session_start', 'a1', {})).toBe(false);
    expect(ch(x).event?.('file_upload', 'a1', upload)).not.toBe(false); // detached, still in the window
    expect(store.getPendingPrint('a1')?.photoUrl).toBe(upload.param2);

    advance(PENDING_PRINT_EXPIRY_MS + 1_000);
    expect(ch(x).event?.('file_upload', 'a1', upload) ?? false).toBe(false);
  });

  it('a countdown running when the event closes calls nobody', () => {
    const ea = openEvent('A');
    const a = booth('Booth A', ea);
    addJob('a1', ea);
    newRuntime().start();
    advance(300);
    expect(store.forBooth(a, ea).getBoothState()).toBe('ANNOUNCING');

    store.closeEvent(ea);
    runtime!.refresh();
    advance(11_000);
    expect(ch(a).sent).toEqual([]);
    expect(status('a1')).toBe('queued');
    expect(store.forBooth(a, ea).getBoothState()).toBe('IDLE');
    expect(runtime!.forEvent(ea)?.queue.getAnnouncement()).toBeNull();
  });

  it('one booth failing to build does not stop the others, and is retried on the next refresh', () => {
    booth('Booth A', openEvent('A'));
    booth('Booth B', openEvent('B'));
    vi.mocked(createQueueService).mockImplementationOnce(() => { throw new Error('boom'); });
    expect(() => newRuntime().start()).not.toThrow();
    expect(runtime!.all()).toHaveLength(1);
    runtime!.refresh();
    expect(runtime!.all()).toHaveLength(2);
  });
});
