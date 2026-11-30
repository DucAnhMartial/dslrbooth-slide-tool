import { describe, it, expect, afterEach, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import { createCmsIpGate } from '../src/cms/cmsIpGate';
import { createCmsRouter } from '../src/cms/cmsRouter';
import { hashPassword } from '../src/cms/cmsAuth';
import { BoothRuntime } from '../src/booth/boothRuntime';
import type { AgentChannel } from '../src/agent/agentServer';

// Multi-event Task 11: the CMS Booth page, through the real router stack
// (IP gate, login, session) on a real store and a real BoothRuntime.

const WHITELISTED_IP = '10.0.0.5';
const CMS_CFG = {
  CMS_USERNAME: 'operator',
  CMS_PASSWORD_HASH: hashPassword('operator-pass-t11'),
  CMS_SESSION_COOKIE_NAME: 'cms_session',
};

interface FakeChannel extends AgentChannel {
  online: boolean;
  events: Array<{ type: string }>;
  disconnects: Array<number | undefined>;
}

function fakeChannel(): FakeChannel {
  const c: FakeChannel = {
    online: true,
    events: [],
    disconnects: [],
    disconnect(code) { c.disconnects.push(code); },
    sendCommand: () => true,
    sendEvent(p) { c.events.push(p); return c.online; },
    isAgentOnline: () => c.online,
    registerAckHandler() {},
    registerEventHandler() {},
    registerDisconnectHandler() {},
    registerConfigRequestHandler() {},
    clearHandlers() {},
  };
  return c;
}

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
  vi.restoreAllMocks();
});

async function build() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cms-booths-'));
  const store = new LocalStore(path.join(dir, 'test.sqlite'));
  const channels = new Map<string, FakeChannel>();
  const agentServer = {
    channel(id: string): FakeChannel {
      let c = channels.get(id);
      if (!c) { c = fakeChannel(); channels.set(id, c); }
      return c;
    },
  };
  const runtime = new BoothRuntime({ store, agentServer });
  cleanups.push(() => { runtime.stop(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); });

  const app = express();
  app.use((req, _res, next) => {
    Object.defineProperty(req, 'ip', { value: WHITELISTED_IP, configurable: true });
    next();
  });
  app.use('/cms', createCmsIpGate([WHITELISTED_IP]), createCmsRouter(store, CMS_CFG, agentServer, runtime));

  const login = await request(app).post('/cms/login').type('form')
    .send({ username: 'operator', password: 'operator-pass-t11' });
  const raw = login.headers['set-cookie'];
  const cookie = (Array.isArray(raw) ? raw[0] : String(raw)).split(';')[0];
  return { app, cookie, store, runtime, channels, agentServer };
}

function openEvent(store: LocalStore, name: string): string {
  const { id } = store.createEvent({ name });
  store.openEvent(id, Date.now() - 1000);
  return id;
}

describe('CMS booths', () => {
  it('creating a booth returns its token once and the list never shows it again', async () => {
    const h = await build();
    const created = await request(h.app).post('/cms/api/booths').set('Cookie', h.cookie).send({ name: 'Booth sảnh A' });
    expect(created.status).toBe(201);
    expect(typeof created.body.id).toBe('string');
    expect(typeof created.body.token).toBe('string');
    expect(h.store.findBoothByToken(created.body.token)?.id).toBe(created.body.id);

    const list = await request(h.app).get('/cms/booths').set('Cookie', h.cookie);
    expect(list.status).toBe(200);
    expect(list.text).toContain('Booth sảnh A');
    expect(list.text).not.toContain(created.body.token);

    const rotated = await request(h.app).post(`/cms/api/booths/${created.body.id}/rotate`).set('Cookie', h.cookie).send({});
    expect(rotated.status).toBe(200);
    expect(rotated.body.token).not.toBe(created.body.token);
    expect(h.store.findBoothByToken(created.body.token)).toBeUndefined();
    expect(h.store.findBoothByToken(rotated.body.token)?.id).toBe(created.body.id);
    // The Agent still connected on the old code is cut off, so it cannot hold the booth.
    expect(h.channels.get(created.body.id)?.disconnects).toEqual([4001]);
    const again = await request(h.app).get('/cms/booths').set('Cookie', h.cookie);
    expect(again.text).not.toContain(rotated.body.token);
  });

  it('refuses an empty name and an unknown booth', async () => {
    const h = await build();
    expect((await request(h.app).post('/cms/api/booths').set('Cookie', h.cookie).send({ name: '  ' })).status).toBe(400);
    expect((await request(h.app).post('/cms/api/booths/nope/rotate').set('Cookie', h.cookie).send({})).status).toBe(404);
  });

  it('booth routes keep the session gate', async () => {
    const h = await build();
    expect((await request(h.app).post('/cms/api/booths').send({ name: 'x' })).status).toBe(401);
    expect((await request(h.app).get('/cms/booths')).status).not.toBe(200);
  });

  it('attaching a booth to an event already taken returns 409', async () => {
    const h = await build();
    const ev = openEvent(h.store, 'Sự kiện 1');
    const a = h.store.createBooth('A').id;
    const b = h.store.createBooth('B').id;
    const refresh = vi.spyOn(h.runtime, 'refresh');

    const ok = await request(h.app).post(`/cms/api/booths/${a}/attach`).set('Cookie', h.cookie).send({ eventId: ev });
    expect(ok.status).toBe(200);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(h.runtime.forEvent(ev)?.boothId).toBe(a);

    const taken = await request(h.app).post(`/cms/api/booths/${b}/attach`).set('Cookie', h.cookie).send({ eventId: ev });
    expect(taken.status).toBe(409);
    expect(h.store.listBooths().find((x) => x.id === b)?.eventId).toBeNull();

    const unknownEvent = await request(h.app).post(`/cms/api/booths/${b}/attach`).set('Cookie', h.cookie).send({ eventId: 'nope' });
    expect(unknownEvent.status).toBe(400);

    const detach = await request(h.app).post(`/cms/api/booths/${a}/attach`).set('Cookie', h.cookie).send({ eventId: null });
    expect(detach.status).toBe(200);
    expect(h.store.listBooths().find((x) => x.id === a)?.eventId).toBeNull();
  });

  it('the list shows each booth event, online state, booth state, queue and fault reason', async () => {
    const h = await build();
    const ev = openEvent(h.store, 'Tiệc tất niên');
    const a = h.store.createBooth('Booth A').id;
    h.store.attachBooth(a, ev);
    h.runtime.refresh();
    h.agentServer.channel(a).online = false;
    vi.spyOn(h.runtime.forEvent(ev)!.queue, 'getBoothFault').mockReturnValue({ reason: 'camera_disconnected', since: Date.now() });

    const res = await request(h.app).get('/cms/booths').set('Cookie', h.cookie);
    expect(res.text).toContain('Booth A');
    expect(res.text).toContain('Tiệc tất niên');
    expect(res.text).toContain('Mất kết nối');
    expect(res.text).toContain('camera_disconnected');
  });

  it('release on booth A cannot touch booth B\'s job', async () => {
    const h = await build();
    const evA = openEvent(h.store, 'A');
    const evB = openEvent(h.store, 'B');
    const a = h.store.createBooth('A').id;
    const b = h.store.createBooth('B').id;
    h.store.attachBooth(a, evA);
    h.store.attachBooth(b, evB);
    h.runtime.refresh();
    const releaseA = vi.spyOn(h.runtime.forEvent(evA)!.queue, 'releaseForOperator').mockReturnValue('wrong_job');
    const releaseB = vi.spyOn(h.runtime.forEvent(evB)!.queue, 'releaseForOperator').mockReturnValue('released');

    const res = await request(h.app).post(`/cms/api/booths/${a}/release`).set('Cookie', h.cookie).send({ jobId: 'JOB-OF-B' });
    expect(res.status).toBe(409);
    expect(releaseA).toHaveBeenCalledWith('JOB-OF-B');
    expect(releaseB).not.toHaveBeenCalled();

    const unattached = h.store.createBooth('C').id;
    expect((await request(h.app).post(`/cms/api/booths/${unattached}/release`).set('Cookie', h.cookie).send({ jobId: 'X' })).status).toBe(404);
  });

  it('agent config saved for booth A is pushed only to agent A', async () => {
    const h = await build();
    const a = h.store.createBooth('A').id;
    const b = h.store.createBooth('B').id;

    const res = await request(h.app).post(`/cms/api/booths/${a}/agent`).set('Cookie', h.cookie).send({ logLevel: 'debug' });
    expect(res.status).toBe(200);
    expect(h.agentServer.channel(a).events).toEqual([{ type: 'reload_config' }]);
    expect(h.agentServer.channel(b).events).toEqual([]);
    expect(h.store.forBooth(a, null).getAgentConfig()?.logLevel).toBe('debug');
    expect(h.store.forBooth(b, null).getAgentConfig()?.logLevel).not.toBe('debug');

    const page = await request(h.app).get(`/cms/booths/${a}/agent`).set('Cookie', h.cookie);
    expect(page.status).toBe(200);
    expect(page.text).toContain(`/cms/api/booths/${a}/agent`);
    expect((await request(h.app).get('/cms/booths/nope/agent').set('Cookie', h.cookie)).status).toBe(404);
  });
});
