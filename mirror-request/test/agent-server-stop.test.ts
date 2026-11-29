import { afterEach, describe, expect, it } from 'vitest';
import http from 'http';
import { WebSocket } from 'ws';
import { AgentServer } from '../src/agent/agentServer';

// wss.close() in noServer mode leaves established sockets open, so shutdown
// would wait on server.close() forever and a late Agent message could reach a
// store that has already been closed.

describe('AgentServer.stop()', () => {
  const server = http.createServer();

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('closes the connected Agent socket', async () => {
    const agentServer = new AgentServer();
    agentServer.start(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('missing address');
    const client = new WebSocket(`ws://127.0.0.1:${address.port}/agent`, {
      headers: { authorization: 'Bearer test-agent-token' },
    });
    await new Promise<void>((resolve, reject) => {
      client.once('open', resolve);
      client.once('error', reject);
    });

    const closed = new Promise<boolean>((resolve) => {
      client.once('close', () => resolve(true));
      setTimeout(() => resolve(false), 500);
    });
    agentServer.stop();

    expect(await closed).toBe(true);
  });
});
