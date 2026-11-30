import { afterEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import { WebSocket } from 'ws';
import request from 'supertest';
import { LocalStore } from '../src/state/localStore';
import { DisplayServer } from '../src/display/displayServer';
import { createApp } from '../src/app';
import { getConfig } from '../src/config';
import type { AgentServer } from '../src/agent/agentServer';
import type { BoothRuntime, DefaultBoothQueue } from '../src/booth/boothRuntime';

// Multi-event §5.5: a room screen follows exactly one event. Everything here
// runs on one real store holding two open events with a guest queued and a
// photo taken in each, so a leak shows up as the other event's name.

const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
let counter = 0;
const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length) {
    try {
      cleanups.pop()?.();
    } catch {
      /* already closed */
    }
  }
});

function seed() {
  counter += 1;
  const store = new LocalStore(`./data/test-display-multi-${process.pid}-${Date.now()}-${counter}.sqlite`);
  cleanups.push(() => store.close());
  const now = Date.now();
  const events: Record<string, string> = {};
  for (const [key, code] of [['A', 'ETS-A'], ['B', 'ETS-B']] as const) {
    const id = store.createEvent({ name: `Event ${key}` }).id;
    store.linkEventToEts(id, code);
    store.openEvent(id, now - 60_000);
    events[key] = id;
    store.ingestRegistration(
      { id: `reg-${key}`, name: `Guest Of ${key}`, email: `${key}@example.com`, phone: '', mode: 'print',
        registered_at: '2026-11-30 10:00:00.000000', queued_at: now, received_at: now },
      { etsEventCode: code },
    );
    store.recordEventPhoto({ jobId: `photo-job-${key}`, eventId: id, guestName: `Shot Of ${key}`,
      photoUrl: `https://example.com/${key}.jpg`, capturedAt: now - 3_600_000 });
  }
  return { store, A: events.A!, B: events.B! };
}

type Fault = { reason: string; since: number } | undefined;

function entry(store: LocalStore, boothId: string, eventId: string, fault: Fault = undefined) {
  const scoped = store.forBooth(boothId, eventId);
  return {
    boothId,
    eventId,
    store: scoped,
    channel: { isAgentOnline: () => boothId === 'booth-a' },
    queue: {
      getBoothFault: () => fault,
      getAnnouncement: () => null,
      getQueueLength: () => scoped.getQueuedGuestSummaries(50).length,
    },
  };
}

// The legacy queue/agent must never be read on the per-event path.
const legacyQueue = {
  getBoothFault: () => { throw new Error('legacy queue read'); },
  getAnnouncement: () => { throw new Error('legacy queue read'); },
  getQueueLength: () => { throw new Error('legacy queue read'); },
};
const legacyAgent = { isAgentOnline: () => { throw new Error('legacy agent read'); } } as unknown as AgentServer;

async function startDisplay(opts: ConstructorParameters<typeof DisplayServer>[3], store: LocalStore) {
  const httpServer = http.createServer();
  const display = new DisplayServer(legacyQueue, legacyAgent, store, { displayWhitelist: LOOPBACK, ...opts });
  display.start(httpServer);
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  cleanups.push(() => { display.stop(); httpServer.close(); });
  const addr = httpServer.address();
  if (!addr || typeof addr === 'string') throw new Error('no address');
  return addr.port;
}

/** Opens a screen and reports its first message (if any) and how it closed (if it did, within a moment). */
function connect(port: number, query: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/display${query}`);
  cleanups.push(() => ws.close());
  const messages: unknown[] = [];
  ws.on('message', (raw) => messages.push(JSON.parse(String(raw))));
  const first = new Promise<{ data: Record<string, unknown> }>((resolve) =>
    ws.once('message', (raw) => resolve(JSON.parse(String(raw)))));
  const closed = new Promise<number>((resolve) => ws.once('close', (code) => resolve(code)));
  return { ws, messages, first, closed };
}

describe('room screen per event (multi-event §5.5)', () => {
  it("a screen for event A receives only A's names, queue and photos", async () => {
    const { store, A, B } = seed();
    const port = await startDisplay({
      requireEvent: true,
      resolveEvent: (id) => (id === A ? entry(store, 'booth-a', A) : id === B ? entry(store, 'booth-b', B) : undefined),
    }, store);

    const a = await connect(port, `?event=${encodeURIComponent(A)}`).first;
    const b = await connect(port, `?event=${encodeURIComponent(B)}`).first;

    const textA = JSON.stringify(a.data);
    expect(textA).toContain('Guest Of A');
    expect(textA).toContain('Shot Of A');
    expect(textA).not.toContain('Of B');
    expect(a.data.queueLength).toBe(1);
    expect(a.data.agentOnline).toBe(true);
    expect((a.data.eventConfig as { id: string }).id).toBe(A);

    const textB = JSON.stringify(b.data);
    expect(textB).toContain('Guest Of B');
    expect(textB).not.toContain('Of A');
    expect(b.data.agentOnline).toBe(false);
    expect((b.data.eventConfig as { id: string }).id).toBe(B);
  });

  it('an unknown or missing event is closed with 4404 and receives nothing when requireEvent', async () => {
    const { store, A } = seed();
    const port = await startDisplay({ requireEvent: true, resolveEvent: (id) => (id === A ? entry(store, 'booth-a', A) : undefined) }, store);

    for (const query of ['', '?event=', '?event=no-such-event']) {
      const screen = connect(port, query);
      expect(await screen.closed).toBe(4404);
      expect(screen.messages).toEqual([]);
    }
  });

  it('an open event with no booth yet shows its own idle screen with no queue', async () => {
    const { store, A } = seed();
    const port = await startDisplay({ requireEvent: true, resolveEvent: () => undefined }, store);

    const { data } = await connect(port, `?event=${encodeURIComponent(A)}`).first;
    expect((data.eventConfig as { id: string }).id).toBe(A);
    expect(data.upNext).toEqual([]);
    expect(data.queueLength).toBe(0);
    expect(data.guestName).toBeNull();
    expect(data.agentOnline).toBe(false);
    expect(JSON.stringify(data)).not.toContain('Of B');
  });

  it("boothPaused reflects only the event's own booth fault", async () => {
    const { store, A, B } = seed();
    const fault = { reason: 'printer', since: Date.now() };
    const port = await startDisplay({
      requireEvent: true,
      resolveEvent: (id) => (id === A ? entry(store, 'booth-a', A, fault) : id === B ? entry(store, 'booth-b', B) : undefined),
    }, store);

    expect((await connect(port, `?event=${encodeURIComponent(A)}`).first).data.boothPaused).toBe(true);
    expect((await connect(port, `?event=${encodeURIComponent(B)}`).first).data.boothPaused).toBe(false);
  });

  it('the chooser page lists open events by name only', async () => {
    const { store, A, B } = seed();
    store.closeEvent(B);
    const app = createApp({
      config: { ...getConfig(), DISPLAY_IP_WHITELIST: LOOPBACK, CMS_IP_WHITELIST: [] },
      store,
      runtime: {} as BoothRuntime,
      queue: {} as DefaultBoothQueue,
      agentServer: legacyAgent,
      requireDisplayEvent: true,
    } as Parameters<typeof createApp>[0]);

    for (const path of ['/display-screen', '/display-screen?view=slides']) {
      const res = await request(app).get(path);
      expect(res.status).toBe(200);
      expect(res.text).toContain('Event A');
      expect(res.text).toContain(`event=${encodeURIComponent(A)}`);
      expect(res.text).not.toContain('Event B');
      expect(res.text).not.toContain('Guest Of');
      expect(res.text).not.toContain('Shot Of');
      expect(res.text).not.toContain('new WebSocket');
    }
    expect((await request(app).get('/display-screen?view=slides')).text).toContain('view=slides');

    const screen = await request(app).get(`/display-screen?event=${encodeURIComponent(A)}`);
    expect(screen.text).toContain('new WebSocket');
    expect(screen.text).toContain("get('event')");
  });
});
