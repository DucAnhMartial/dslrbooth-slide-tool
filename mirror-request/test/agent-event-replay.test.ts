import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { WebSocket } from 'ws';
import { AgentServer } from '../src/agent/agentServer';
import { LocalStore } from '../src/state/localStore';

describe('Agent event replay protection', () => {
  let dir: string;
  let server: http.Server;
  let agentServer: AgentServer;
  let store: LocalStore;
  let client: WebSocket;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-event-replay-'));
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
    client?.close();
    agentServer?.stop();
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    store?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function sendAndCollect(message: object): Promise<Record<string, unknown>> {
    return new Promise((resolve) => {
      client.once('message', (raw) => resolve(JSON.parse(raw.toString())));
      client.send(JSON.stringify(message));
    });
  }

  function sendAndExpectNoMessage(message: object): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, 50);
      client.once('message', (raw) => {
        clearTimeout(timer);
        reject(new Error(`unexpected message: ${raw.toString()}`));
      });
      client.send(JSON.stringify(message));
    });
  }

  it('acks every identified delivery but handles an event id only once', async () => {
    const handler = vi.fn();
    agentServer.registerEventHandler(handler);
    const event = { type: 'event', event_id: 'evt-1', event: 'session_start', jobId: 'job-1' };

    await expect(sendAndCollect(event)).resolves.toEqual({ type: 'event_ack', event_id: 'evt-1' });
    await expect(sendAndCollect(event)).resolves.toEqual({ type: 'event_ack', event_id: 'evt-1' });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('preserves the old Agent path without an ack or dedup requirement', async () => {
    const handler = vi.fn();
    agentServer.registerEventHandler(handler);
    const messages: unknown[] = [];
    client.on('message', (raw) => messages.push(JSON.parse(raw.toString())));

    client.send(JSON.stringify({ type: 'event', event: 'session_end', jobId: 'job-1' }));
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(1));
    expect(messages).toEqual([]);
  });

  it('leaves an identified event replayable when application fails', async () => {
    const handler = vi.fn()
      .mockImplementationOnce(() => { throw new Error('database unavailable'); })
      .mockImplementationOnce(() => undefined);
    agentServer.registerEventHandler(handler);
    const event = { type: 'event', event_id: 'evt-retry', event: 'file_upload', jobId: 'job-1' };

    await sendAndExpectNoMessage(event);
    expect(store.hasSeenAgentEvent('evt-retry')).toBe(false);

    await expect(sendAndCollect(event)).resolves.toEqual({ type: 'event_ack', event_id: 'evt-retry' });
    expect(handler).toHaveBeenCalledTimes(2);
    expect(store.hasSeenAgentEvent('evt-retry')).toBe(true);
  });

  it('rolls back a handler that throws midway, so the replay applies exactly once', async () => {
    let calls = 0;
    agentServer.registerEventHandler(() => {
      calls += 1;
      store.enqueueJob({ id: 'job-half', queued_at: 1_000 });
      if (calls === 1) throw new Error('crash after first write');
    });
    const event = { type: 'event', event_id: 'evt-half', event: 'file_upload', jobId: 'job-1' };

    await sendAndExpectNoMessage(event);
    expect(store.getJob('job-half')).toBeUndefined();
    expect(store.hasSeenAgentEvent('evt-half')).toBe(false);

    await expect(sendAndCollect(event)).resolves.toEqual({ type: 'event_ack', event_id: 'evt-half' });
    await expect(sendAndCollect(event)).resolves.toEqual({ type: 'event_ack', event_id: 'evt-half' });
    expect(calls).toBe(2);
    expect(store.getJob('job-half')).toBeDefined();
  });

  it('rolls back the handler\'s writes when the replay marker cannot be persisted', async () => {
    agentServer.registerEventHandler(() => store.enqueueJob({ id: 'job-unmarked', queued_at: 1_000 }));
    vi.spyOn(store, 'markAgentEventSeen').mockImplementation(() => { throw new Error('disk full'); });

    await sendAndExpectNoMessage({ type: 'event', event_id: 'evt-unmarked', event: 'session_start', jobId: 'job-1' });
    expect(store.getJob('job-unmarked')).toBeUndefined();
  });

  it('does not ack when replay marker persistence fails after application', async () => {
    const handler = vi.fn();
    agentServer.registerEventHandler(handler);
    vi.spyOn(store, 'markAgentEventSeen').mockImplementation(() => { throw new Error('disk full'); });

    await sendAndExpectNoMessage({
      type: 'event', event_id: 'evt-marker-failure', event: 'session_start', jobId: 'job-1',
    });
    expect(handler).toHaveBeenCalledOnce();
  });
});
