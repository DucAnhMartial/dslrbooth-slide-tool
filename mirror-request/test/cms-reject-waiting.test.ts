import { describe, it, expect, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import { createCmsIpGate } from '../src/cms/cmsIpGate';
import { createSessionStore, createRequireSession } from '../src/cms/cmsAuth';
import { createCmsEventRoutes } from '../src/cms/cmsEventRoutes';

// Spec 2026-11-30 multi-event §5.2: the operator drops an event's waiting
// guests from the CMS — they are failed, never deleted.

const WHITELISTED_IP = '10.0.0.5';
const tmpDirs: string[] = [];
const openStores: LocalStore[] = [];

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-cms-reject-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const s of openStores.splice(0)) s.close();
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function build() {
  const store = new LocalStore(path.join(makeTmpDir(), 'test.sqlite'));
  openStores.push(store);
  const app = express();
  app.use((req, _res, next) => {
    Object.defineProperty(req, 'ip', { value: WHITELISTED_IP, configurable: true });
    next();
  });
  const sessions = createSessionStore();
  const token = sessions.create('operator');
  app.use(
    '/cms',
    createCmsIpGate([WHITELISTED_IP]),
    express.json(),
    createRequireSession(sessions, 'cms_session'),
    createCmsEventRoutes(store, { refresh() {} }, { uploadDir: makeTmpDir(), maxBytes: 5_242_880 }),
  );
  return { app, store, cookie: `cms_session=${token}` };
}

function guest(store: LocalStore, id: string, code: string, at: number): void {
  store.ingestRegistration({
    id, name: `Khách ${id}`, email: `${id}@example.com`, phone: '', mode: 'print',
    registered_at: '2026-11-30 10:00:00.000000', ets_event_code: code, received_at: at, queued_at: at,
  }, { etsEventCode: code });
}

function seed() {
  const h = build();
  const a = h.store.createEvent({ name: 'Sự kiện A' });
  const b = h.store.createEvent({ name: 'Sự kiện B' });
  h.store.linkEventToEts(a.id, 'EVTA');
  h.store.linkEventToEts(b.id, 'EVTB');
  h.store.openEvent(a.id, 1000);
  h.store.openEvent(b.id, 1000);
  guest(h.store, 'A1', 'EVTA', 2000);
  guest(h.store, 'A2', 'EVTA', 2001);
  guest(h.store, 'A3', 'EVTA', 2002);
  guest(h.store, 'B1', 'EVTB', 2003);
  h.store.updateJobStatus('A3', 'in_progress', 'session_started_at', 3000);
  return { ...h, a, b };
}

function job(store: LocalStore, id: string) {
  return store.getJob(id);
}

describe('CMS reject waiting guests', () => {
  it('fails only the queued jobs of that event, with operator_rejected, and returns the count', async () => {
    const h = seed();

    const page = await request(h.app).get(`/cms/events/${h.a.id}/reject-waiting`).set('Cookie', h.cookie).expect(200);
    expect(page.text).toContain('Từ chối 2 khách đang chờ của sự kiện «Sự kiện A»?');
    expect(page.text).toContain('khách đang chụp không bị ảnh hưởng');
    const list = await request(h.app).get('/cms/events').set('Cookie', h.cookie).expect(200);
    expect(list.text).toContain(`/cms/events/${h.a.id}/reject-waiting`);

    const res = await request(h.app).post(`/cms/api/events/${h.a.id}/reject-waiting`).set('Cookie', h.cookie)
      .send({ confirmed: true }).expect(200);
    expect(res.body).toEqual({ rejected: 2 });

    for (const id of ['A1', 'A2']) {
      expect(job(h.store, id)).toMatchObject({ status: 'failed', stall_reason: 'operator_rejected' });
    }
    expect(job(h.store, 'A3')?.status).toBe('in_progress');
    expect(job(h.store, 'B1')?.status).toBe('queued');

    // Nothing left to reject: the link goes away and a repeat is a no-op.
    const after = await request(h.app).get('/cms/events').set('Cookie', h.cookie).expect(200);
    expect(after.text).not.toContain(`/cms/events/${h.a.id}/reject-waiting`);
    const again = await request(h.app).post(`/cms/api/events/${h.a.id}/reject-waiting`).set('Cookie', h.cookie)
      .send({ confirmed: true }).expect(200);
    expect(again.body).toEqual({ rejected: 0 });
  });

  it('refuses an unconfirmed POST with 409 and writes nothing', async () => {
    const h = seed();
    await request(h.app).post(`/cms/api/events/${h.a.id}/reject-waiting`).set('Cookie', h.cookie).send({}).expect(409);
    await request(h.app).post(`/cms/api/events/${h.a.id}/reject-waiting`).set('Cookie', h.cookie)
      .send({ confirmed: 'true' }).expect(409);
    expect(job(h.store, 'A1')?.status).toBe('queued');
  });

  it('refuses an unauthenticated POST with 401 and writes nothing', async () => {
    const h = seed();
    await request(h.app).post(`/cms/api/events/${h.a.id}/reject-waiting`).send({ confirmed: true }).expect(401);
    expect(job(h.store, 'A1')?.status).toBe('queued');
  });

  it('answers 404 for an unknown event', async () => {
    const h = seed();
    await request(h.app).post('/cms/api/events/missing/reject-waiting').set('Cookie', h.cookie)
      .send({ confirmed: true }).expect(404);
    await request(h.app).get('/cms/events/missing/reject-waiting').set('Cookie', h.cookie).expect(404);
  });
});
