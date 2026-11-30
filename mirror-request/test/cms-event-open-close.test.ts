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
import { createCmsPhotoRoutes } from '../src/cms/cmsPhotoRoutes';

// Multi-event Task 10: an event is linked to an ets_web event code and opened
// or closed from the CMS; the global "activate" switch is gone.

const WHITELISTED_IP = '10.0.0.5';
const tmpDirs: string[] = [];
const openStores: LocalStore[] = [];

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-cms-open-close-'));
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
  const runtime = { refreshes: 0, refresh() { this.refreshes += 1; } };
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
    createCmsEventRoutes(store, runtime, { uploadDir: makeTmpDir(), maxBytes: 5_242_880 }),
    createCmsPhotoRoutes(store),
  );
  return { app, store, runtime, cookie: `cms_session=${token}` };
}

describe('CMS event open/close (multi-event)', () => {
  it('linking a code shows it on the event page and a duplicate code is refused with 409', async () => {
    const h = build();
    const a = h.store.createEvent({ name: 'Sự kiện A' });
    const b = h.store.createEvent({ name: 'Sự kiện B' });

    await request(h.app).post(`/cms/api/events/${a.id}/ets-code`).set('Cookie', h.cookie)
      .send({ etsEventCode: '  EVT42 ' }).expect(200);
    const pageA = await request(h.app).get(`/cms/events/${a.id}`).set('Cookie', h.cookie).expect(200);
    expect(pageA.text).toContain('Sự kiện ETS: <code>EVT42</code>');
    const list = await request(h.app).get('/cms/events').set('Cookie', h.cookie).expect(200);
    expect(list.text).toContain('EVT42');
    expect(h.runtime.refreshes).toBe(1);

    const dup = await request(h.app).post(`/cms/api/events/${b.id}/ets-code`).set('Cookie', h.cookie)
      .send({ etsEventCode: 'EVT42' });
    expect(dup.status).toBe(409);
    expect(h.store.listEvents().find((e) => e.id === b.id)?.etsEventCode).toBeNull();

    await request(h.app).post('/cms/api/events/missing/ets-code').set('Cookie', h.cookie)
      .send({ etsEventCode: 'X' }).expect(404);
    await request(h.app).post(`/cms/api/events/${a.id}/ets-code`).set('Cookie', h.cookie)
      .send({ etsEventCode: 42 }).expect(400);
  });

  it('open then close toggles intake (via store) and calls runtime.refresh', async () => {
    const h = build();
    const e = h.store.createEvent({ name: 'Sự kiện A' });
    h.store.linkEventToEts(e.id, 'EVTA');

    const openPage = await request(h.app).get(`/cms/events/${e.id}/open`).set('Cookie', h.cookie).expect(200);
    expect(openPage.text).toContain('Chỉ khách check-in từ bây giờ mới vào hàng chờ.');

    // The confirmation is carried to the server, not left to a dialog.
    await request(h.app).post(`/cms/api/events/${e.id}/open`).set('Cookie', h.cookie).send({}).expect(409);
    expect(h.store.getOpenEvents()).toEqual([]);
    expect(h.runtime.refreshes).toBe(0);

    await request(h.app).post(`/cms/api/events/${e.id}/open`).set('Cookie', h.cookie)
      .send({ confirmed: true }).expect(200);
    expect(h.store.getOpenEvents().map((o) => o.id)).toEqual([e.id]);
    expect(h.runtime.refreshes).toBe(1);
    const list = await request(h.app).get('/cms/events').set('Cookie', h.cookie).expect(200);
    expect(list.text).toContain('Đang mở');

    const closePage = await request(h.app).get(`/cms/events/${e.id}/close`).set('Cookie', h.cookie).expect(200);
    expect(closePage.text).toContain('Ngưng nhận khách mới và ngưng gọi. Khách đang chờ được giữ lại.');
    await request(h.app).post(`/cms/api/events/${e.id}/close`).set('Cookie', h.cookie)
      .send({ confirmed: true }).expect(200);
    expect(h.store.getOpenEvents()).toEqual([]);
    expect(h.runtime.refreshes).toBe(2);

    await request(h.app).post('/cms/api/events/missing/open').set('Cookie', h.cookie)
      .send({ confirmed: true }).expect(404);
  });

  it('the activate route is gone (404)', async () => {
    const h = build();
    const e = h.store.createEvent({ name: 'Sự kiện A' });
    await request(h.app).post(`/cms/api/events/${e.id}/activate`).set('Cookie', h.cookie)
      .send({ confirmed: true }).expect(404);
    await request(h.app).get(`/cms/events/${e.id}/activate`).set('Cookie', h.cookie).expect(404);
    const list = await request(h.app).get('/cms/events').set('Cookie', h.cookie).expect(200);
    expect(list.text).not.toContain('Kích hoạt');
    expect(list.text).not.toContain('Đang phát');
  });

  it("the photo page lists only the chosen event's photos", async () => {
    const h = build();
    const a = h.store.createEvent({ name: 'Sự kiện A' });
    const b = h.store.createEvent({ name: 'Sự kiện B' });
    h.store.recordEventPhoto({ eventId: a.id, jobId: 'job-a', photoUrl: 'https://fotoshare.co/i/a', guestName: 'Khách Alpha', capturedAt: 1 });
    h.store.recordEventPhoto({ eventId: b.id, jobId: 'job-b', photoUrl: 'https://fotoshare.co/i/b', guestName: 'Khách Beta', capturedAt: 2 });
    // The global pointer must not steer the page any more.
    h.store.setActiveEvent(b.id);

    const chosen = await request(h.app).get(`/cms/photos?event=${a.id}`).set('Cookie', h.cookie).expect(200);
    expect(chosen.text).toContain('Khách Alpha');
    expect(chosen.text).not.toContain('Khách Beta');

    // No ?event=: the first open event, not the active pointer.
    h.store.openEvent(a.id);
    const bare = await request(h.app).get('/cms/photos').set('Cookie', h.cookie).expect(200);
    expect(bare.text).toContain('Khách Alpha');
    expect(bare.text).not.toContain('Khách Beta');
  });

  it('refuses to open an event with no ets_event_code (it would take no guests)', async () => {
    const h = build();
    const e = h.store.createEvent({ name: 'Sự kiện A' });
    const res = await request(h.app).post(`/cms/api/events/${e.id}/open`).set('Cookie', h.cookie)
      .send({ confirmed: true });
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('mã sự kiện');
    expect(h.store.getOpenEvents()).toEqual([]);
    expect(h.runtime.refreshes).toBe(0);
  });

  it('refuses to delete an event that is open, has a booth, or still has waiting guests', async () => {
    const h = build();
    const e = h.store.createEvent({ name: 'Sự kiện A' });
    h.store.linkEventToEts(e.id, 'EVTA');
    h.store.openEvent(e.id, 1000);
    const del = () => request(h.app).post(`/cms/api/events/${e.id}/delete`).set('Cookie', h.cookie)
      .send({ confirmName: 'Sự kiện A' });

    // Open.
    let res = await del();
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('đang mở');

    // Closed, but a guest still waits in its queue.
    h.store.ingestRegistration({
      id: 'R1', name: 'Khách', email: 'r1@example.com', phone: '', mode: 'print',
      registered_at: '2026-11-30 10:00:00.000000', ets_event_code: 'EVTA', received_at: 2000, queued_at: 2000,
    }, { etsEventCode: 'EVTA' });
    h.store.closeEvent(e.id);
    res = await del();
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('khách');

    // No waiting guest, but a booth is attached.
    h.store.failJob('R1', 'test');
    const booth = h.store.createBooth('Booth 1');
    h.store.attachBooth(booth.id, e.id);
    res = await del();
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('booth');
    expect(h.store.listEvents().map((x) => x.id)).toEqual([e.id]);

    h.store.attachBooth(booth.id, null);
    await del().expect(200);
    expect(h.store.listEvents()).toEqual([]);
  });
});
