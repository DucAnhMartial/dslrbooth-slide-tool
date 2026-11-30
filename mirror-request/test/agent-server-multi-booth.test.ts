import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import http from 'http';
import { WebSocket } from 'ws';
import { AgentServer } from '../src/agent/agentServer';

// No store and no DisplayServer import: this suite needs neither (see agent-replacement.test.ts).
const TOKENS: Record<string, string> = { 'tok-a': 'A', 'tok-b': 'B' };
const STALE_MS = 50;

describe('AgentServer: one live connection per booth', () => {
  let httpServer: http.Server | undefined;
  let agentServer: AgentServer | undefined;
  let port: number;
  let openSockets: WebSocket[] = [];
  let seen: Array<[string, number]> = [];

  beforeEach(async () => {
    seen = [];
    httpServer = http.createServer();
    agentServer = new AgentServer({
      heartbeatTimeoutMs: STALE_MS,
      resolveBooth: (token) => TOKENS[token],
      onBoothSeen: (boothId, now) => { seen.push([boothId, now]); },
    });
    agentServer.start(httpServer);
    await new Promise<void>((resolve) => httpServer?.listen(0, '127.0.0.1', resolve));
    const address = httpServer.address();
    if (!address || typeof address === 'string') throw new Error('Missing server address');
    port = address.port;
    openSockets = [];
  });

  afterEach(async () => {
    for (const ws of openSockets) {
      try { ws.terminate(); } catch { /* already closed */ }
    }
    agentServer?.stop();
    if (httpServer?.listening) {
      await new Promise<void>((resolve) => httpServer?.close(() => resolve()));
    }
  });

  function connect(token: string): Promise<WebSocket> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/agent`, {
        headers: { authorization: `Bearer ${token}` },
      });
      openSockets.push(ws);
      ws.once('open', () => resolve(ws));
      ws.once('error', reject);
    });
  }

  const nextMessage = (ws: WebSocket): Promise<Record<string, unknown>> =>
    new Promise((resolve) => ws.once('message', (raw) => resolve(JSON.parse(raw.toString()))));
  const tick = (ms = 30): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

  it('two booths connect at once and neither displaces the other', async () => {
    const a = await connect('tok-a');
    const b = await connect('tok-b');
    await tick();
    expect(a.readyState).toBe(WebSocket.OPEN);
    expect(b.readyState).toBe(WebSocket.OPEN);
    expect(agentServer?.getRefusedConnections().count).toBe(0);
    expect(seen.map(([id]) => id).sort()).toEqual(['A', 'B']);
  });

  it('a command on channel A reaches only agent A', async () => {
    const a = await connect('tok-a');
    const b = await connect('tok-b');
    await tick();
    let bGot = false;
    b.on('message', () => { bGot = true; });
    const got = nextMessage(a);
    expect(agentServer?.channel('A').sendCommand({ type: 'command', action: 'start', jobId: 'job-a' })).toBe(true);
    expect((await got).jobId).toBe('job-a');
    await tick();
    expect(bGot).toBe(false);
  });

  it('an ack from agent B reaches only channel B\'s handler', async () => {
    const acksA: string[] = [];
    const acksB: string[] = [];
    agentServer?.channel('A').registerAckHandler((jobId) => acksA.push(jobId));
    agentServer?.channel('B').registerAckHandler((jobId) => acksB.push(jobId));
    await connect('tok-a');
    const b = await connect('tok-b');
    b.send(JSON.stringify({ type: 'ack', jobId: 'job-b', ok: true }));
    await tick();
    expect(acksB).toEqual(['job-b']);
    expect(acksA).toEqual([]);
  });

  it('a wrong token is refused', async () => {
    await expect(connect('tok-nope')).rejects.toThrow(/401/);
  });

  it('a second agent with the same booth token follows the existing replace/refuse rule', async () => {
    const a1 = await connect('tok-a');
    const b = await connect('tok-b');
    const a2 = await connect('tok-a');
    const code = await new Promise<number>((resolve) => a2.once('close', (c) => resolve(c)));
    expect(code).toBe(4009);
    expect(a1.readyState).toBe(WebSocket.OPEN);
    expect(agentServer?.getRefusedConnections().count).toBe(1);

    await tick(STALE_MS + 30);
    const a3 = await connect('tok-a');
    await new Promise<void>((resolve) => a1.readyState === WebSocket.CLOSED ? resolve() : a1.once('close', () => resolve()));
    expect(a3.readyState).toBe(WebSocket.OPEN);
    expect(b.readyState).toBe(WebSocket.OPEN);
  });

  it('disconnect() cuts the live agent off at once, fires the disconnect handler once, and frees the booth', async () => {
    let disconnects = 0;
    agentServer?.channel('A').registerDisconnectHandler(() => { disconnects += 1; });
    const a1 = await connect('tok-a');
    const b = await connect('tok-b');
    await tick();

    const closed = new Promise<number>((resolve) => a1.once('close', (c) => resolve(c)));
    agentServer?.channel('A').disconnect(4001);
    expect(agentServer?.channel('A').isAgentOnline()).toBe(false);
    expect(disconnects).toBe(1);
    expect(await closed).toBe(4001);

    // A fresh heartbeat no longer holds the booth: the real Agent gets in at once.
    const a2 = await connect('tok-a');
    await tick();
    expect(a2.readyState).toBe(WebSocket.OPEN);
    expect(agentServer?.getRefusedConnections().count).toBe(0);
    expect(disconnects).toBe(1);
    expect(b.readyState).toBe(WebSocket.OPEN);
    agentServer?.channel('B').disconnect(); // nobody else is touched; idempotent on A
    agentServer?.channel('A').disconnect();
    agentServer?.channel('A').disconnect();
    expect(disconnects).toBe(2);
  });

  it('isAgentOnline is per channel', async () => {
    expect(agentServer?.channel('A')).toBe(agentServer?.channel('A'));
    const a = await connect('tok-a');
    await tick();
    expect(agentServer?.channel('A').isAgentOnline()).toBe(true);
    expect(agentServer?.channel('B').isAgentOnline()).toBe(false);
    expect(agentServer?.isAgentOnline()).toBe(false); // 'default' has nobody

    let disconnectsA = 0;
    let disconnectsB = 0;
    agentServer?.channel('A').registerDisconnectHandler(() => { disconnectsA++; });
    agentServer?.channel('B').registerDisconnectHandler(() => { disconnectsB++; });
    a.close();
    await tick();
    expect(agentServer?.channel('A').isAgentOnline()).toBe(false);
    expect(disconnectsA).toBe(1);
    expect(disconnectsB).toBe(0);
  });
  it('an event no handler took is not event_acked, so the Agent replays it later', async () => {
    const a = await connect('tok-a');
    const frames: Array<Record<string, unknown>> = [];
    a.on('message', (raw) => frames.push(JSON.parse(raw.toString())));
    const frame = JSON.stringify({ type: 'event', event: 'session_start', jobId: 'job-a', event_id: 'ev-1' });
    a.send(frame);
    a.send(JSON.stringify({ type: 'ack', jobId: 'job-a', ok: true }));
    await tick();
    expect(frames.filter((f) => f.type === 'event_ack')).toEqual([]);

    const got: string[] = [];
    agentServer?.channel('A').registerEventHandler((type) => got.push(type));
    a.send(frame); // the outbox replay
    await tick();
    expect(got).toEqual(['session_start']);
    expect(frames.filter((f) => f.type === 'event_ack')).toEqual([{ type: 'event_ack', event_id: 'ev-1' }]);

    agentServer?.channel('A').clearHandlers();
    a.send(JSON.stringify({ type: 'event', event: 'session_end', jobId: 'job-a', event_id: 'ev-2' }));
    await tick();
    expect(got).toEqual(['session_start']);
    expect(frames.filter((f) => f.type === 'event_ack')).toHaveLength(1);
  });

  it('an event its handler declines (returns false) is not event_acked', async () => {
    const a = await connect('tok-a');
    const frames: Array<Record<string, unknown>> = [];
    a.on('message', (raw) => frames.push(JSON.parse(raw.toString())));
    agentServer?.channel('A').registerEventHandler((_type, jobId) => (jobId === 'foreign' ? false : undefined));
    a.send(JSON.stringify({ type: 'event', event: 'file_upload', jobId: 'foreign', event_id: 'ev-1' }));
    a.send(JSON.stringify({ type: 'event', event: 'file_upload', jobId: 'own', event_id: 'ev-2' }));
    await tick();
    expect(frames.filter((f) => f.type === 'event_ack')).toEqual([{ type: 'event_ack', event_id: 'ev-2' }]);
  });
});
