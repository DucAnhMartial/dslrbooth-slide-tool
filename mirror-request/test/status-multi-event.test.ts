import fs from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LocalStore } from '../src/state/localStore';
import type { AgentChannel } from '../src/agent/agentServer';
import { BoothRuntime } from '../src/booth/boothRuntime';
import { createStatusRouter } from '../src/status/statusRoute';

const cfg = {
  WAIT_ESTIMATE_SAMPLE_SIZE: 20,
  WAIT_ESTIMATE_MIN_SAMPLES: 5,
  WAIT_ESTIMATE_DEFAULT_MS: 180_000,
  STATUS_RATE_LIMIT_WINDOW_MS: 60_000,
  STATUS_RATE_LIMIT_MAX: 1000,
  STATUS_RATE_LIMIT_MAX_KEYS: 10_000,
};

const online = new Map<string, boolean>();
function channel(id: string): AgentChannel {
  return {
    sendCommand: () => true,
    sendEvent: () => true,
    isAgentOnline: () => online.get(id) ?? false,
    registerAckHandler() {},
    registerEventHandler() {},
    registerDisconnectHandler() {},
    registerConfigRequestHandler() {},
    clearHandlers() {},
    disconnect() {},
  };
}

let dir: string;
let store: LocalStore;
let runtime: BoothRuntime;
let app: express.Express;

function addJob(id: string, eventId: string | null, queuedAt: number): void {
  store.ingestRegistration({
    id, name: `Guest ${id}`, email: `${id}@example.invalid`, phone: '', mode: 'print',
    registered_at: '2026-11-30 10:00:00.000000', received_at: queuedAt, queued_at: queuedAt,
  });
  (store as unknown as { db: { prepare: (s: string) => { run: (...p: unknown[]) => void } } }).db
    .prepare('UPDATE queue_job SET event_id = ?, queued_at = ? WHERE id = ?').run(eventId, queuedAt, id);
}

function booth(name: string, eventId: string | null): string {
  const { id } = store.createBooth(name);
  store.attachBooth(id, eventId);
  return id;
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'status-multi-event-'));
  store = new LocalStore(path.join(dir, 'store.sqlite'));
  online.clear();
  runtime = new BoothRuntime({ store, agentServer: { channel } });
  // The legacy queue/agent must never be read once the runtime resolver is given.
  const legacyQueue = { getQueuePosition: () => 99, getQueueLength: () => 99, getAnnouncement: () => null };
  app = express();
  app.use(createStatusRouter(store, legacyQueue, { isAgentOnline: () => true }, cfg, (id) => runtime.forJob(id)));
});

afterEach(() => {
  runtime.stop();
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('/status/:jobId per booth', () => {
  it("position and booth state come from the job's own booth", async () => {
    // Closed events: queues exist but dispatch nobody, so the jobs stay queued.
    const ea = store.createEvent({ name: 'A' }).id;
    const eb = store.createEvent({ name: 'B' }).id;
    const ba = booth('Booth A', ea);
    const bb = booth('Booth B', eb);
    addJob('a1', ea, 1000);
    addJob('a2', ea, 2000);
    addJob('b1', eb, 1500);
    online.set(ba, true);
    online.set(bb, true);
    runtime.start();
    store.forBooth(bb, eb).setBoothBusy();

    const a2 = (await request(app).get('/status/a2')).body;
    expect(a2).toMatchObject({ queuePosition: 2, queueLength: 2, boothPaused: false });

    const a1 = (await request(app).get('/status/a1')).body;
    expect(a1.waitEstimate).toEqual({ lowMinutes: 0, highMinutes: 1 }); // booth A idle

    const b1 = (await request(app).get('/status/b1')).body;
    expect(b1).toMatchObject({ queuePosition: 1, queueLength: 1, boothPaused: false });
    expect(b1.waitEstimate).toEqual({ lowMinutes: 2, highMinutes: 3 }); // booth B busy: one in flight

    online.set(bb, false);
    expect((await request(app).get('/status/b1')).body.boothPaused).toBe(true);
    expect((await request(app).get('/status/a1')).body.boothPaused).toBe(false);
  });

  it('a job of an event with no booth reads waiting, not an error', async () => {
    const ec = store.createEvent({ name: 'C' }).id;
    addJob('c1', ec, 1000);
    runtime.start();

    const res = await request(app).get('/status/c1');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'waiting', boothPaused: true, queuePosition: null, queueLength: 0 });
    expect(res.body).not.toHaveProperty('waitEstimate');
  });

  it('the response keys are unchanged', async () => {
    const ea = store.createEvent({ name: 'A' }).id;
    online.set(booth('Booth A', ea), true);
    addJob('a1', ea, 1000);
    runtime.start();

    const res = await request(app).get('/status/a1');
    expect(Object.keys(res.body).sort()).toEqual([
      'boothPaused', 'guestName', 'jobId', 'photoDelivery', 'queueLength', 'queuePosition', 'status', 'waitEstimate',
    ]);
    expect((await request(app).get('/status/nope')).status).toBe(404);
  });
});
