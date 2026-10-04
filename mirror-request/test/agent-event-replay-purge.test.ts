import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { AgentServer } from '../src/agent/agentServer';
import { LocalStore } from '../src/state/localStore';

// Real timers on purpose. The criterion is "a stale row disappears while the
// process keeps running, with no restart"; fake timers cannot tell that apart
// from a single purge call made in the constructor.
const PURGE_INTERVAL_MS = 40;
const RETENTION_MS = 5_000;
const OBSERVE_MS = 200;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe('agent_event_replay periodic purge (STO-06)', () => {
  let dir: string;
  let server: http.Server;
  let agentServer: AgentServer | undefined;
  let store: LocalStore;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-purge-'));
    store = new LocalStore(path.join(dir, 'store.db'));
    server = http.createServer();
    agentServer = undefined;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    agentServer?.stop();
    server.close();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function startServer(opts: { replayPurgeIntervalMs?: number; replayRetentionMs?: number } = {}): AgentServer {
    agentServer = new AgentServer({ store, ...opts });
    agentServer.start(server);
    return agentServer;
  }

  // The constructor calls purgeAgentEventReplay() with NO argument (store default
  // of 48h); the timer calls it with a number (Date.now() - retention). Counting
  // only numeric-argument calls is what separates the new behaviour from the old.
  const timerCalls = (spy: { mock: { calls: unknown[][] } }) =>
    spy.mock.calls.filter((c) => typeof c[0] === 'number');

  it('removes a stale row without a restart', async () => {
    store.markAgentEventSeen('evt-old', Date.now() - 10_000);
    startServer({ replayPurgeIntervalMs: PURGE_INTERVAL_MS, replayRetentionMs: RETENTION_MS });

    await wait(OBSERVE_MS);

    // true means the row was gone, so this insert is a new row.
    expect(store.markAgentEventSeen('evt-old', Date.now())).toBe(true);
  });

  it('control: keeps a fresh row over the same observation window', async () => {
    store.markAgentEventSeen('evt-fresh', Date.now());
    startServer({ replayPurgeIntervalMs: PURGE_INTERVAL_MS, replayRetentionMs: RETENTION_MS });

    await wait(OBSERVE_MS);

    // false means the row survived: purge works by cutoff, not by wiping the table.
    expect(store.markAgentEventSeen('evt-fresh', Date.now())).toBe(false);
  });

  it('purges more than once and from the timer, not only from the constructor', async () => {
    const spy = vi.spyOn(store, 'purgeAgentEventReplay');
    startServer({ replayPurgeIntervalMs: PURGE_INTERVAL_MS, replayRetentionMs: RETENTION_MS });

    await wait(OBSERVE_MS);

    expect(timerCalls(spy).length).toBeGreaterThanOrEqual(2);
    // The constructor call is still there and still argument-less.
    expect(spy.mock.calls.some((c) => c.length === 0)).toBe(true);
  });

  it('stop() stops the timer', async () => {
    const spy = vi.spyOn(store, 'purgeAgentEventReplay');
    const srv = startServer({ replayPurgeIntervalMs: PURGE_INTERVAL_MS, replayRetentionMs: RETENTION_MS });

    await wait(OBSERVE_MS);
    expect(timerCalls(spy).length).toBeGreaterThanOrEqual(2);

    srv.stop();
    const before = spy.mock.calls.length;
    await wait(OBSERVE_MS);

    expect(spy.mock.calls.length).toBe(before);
  });

  it('defaults to an hourly interval: the timer does not fire within the window', async () => {
    const spy = vi.spyOn(store, 'purgeAgentEventReplay');
    startServer();

    await wait(OBSERVE_MS);

    expect(timerCalls(spy).length).toBe(0);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('a purge failure inside the timer is caught instead of crashing the process', async () => {
    const spy = vi.spyOn(store, 'purgeAgentEventReplay').mockImplementation((before?: number) => {
      if (typeof before === 'number') throw new Error('SQLITE_BUSY simulated');
      return 0;
    });
    const unhandled = vi.fn();
    process.on('uncaughtException', unhandled);
    try {
      startServer({ replayPurgeIntervalMs: PURGE_INTERVAL_MS, replayRetentionMs: RETENTION_MS });
      await wait(OBSERVE_MS);
    } finally {
      process.off('uncaughtException', unhandled);
    }

    expect(timerCalls(spy).length).toBeGreaterThanOrEqual(2);
    expect(unhandled).not.toHaveBeenCalled();
  });
});
