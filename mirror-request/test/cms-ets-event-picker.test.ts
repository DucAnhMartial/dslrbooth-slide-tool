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
import { createEtsEventCatalog, type EtsEvent, type EtsEventCatalog } from '../src/ingestion/etsEventCatalog';

// The ets event code is picked from ets_web's own list (VIEW photobooth.ets_events),
// never typed: a typo used to leave an open event that silently received no guest.

const IP = '10.0.0.5';
const tmpDirs: string[] = [];
const stores: LocalStore[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-ets-picker-'));
  tmpDirs.push(d);
  return d;
}

const ETS: EtsEvent[] = [
  { id: 2, eventCode: 'GALA26', name: 'Gala 2026', startTime: '2026-12-05 18:00' },
  { id: 1, eventCode: 'EXPO26', name: 'Expo <2026>', startTime: '2026-11-01 09:00' },
];

function build(catalog: EtsEventCatalog) {
  const store = new LocalStore(path.join(tmp(), 'test.sqlite'));
  stores.push(store);
  const app = express();
  app.use((req, _res, next) => {
    Object.defineProperty(req, 'ip', { value: IP, configurable: true });
    next();
  });
  const sessions = createSessionStore();
  const token = sessions.create('operator');
  app.use('/cms', createCmsIpGate([IP]), express.json(), createRequireSession(sessions, 'cms_session'),
    createCmsEventRoutes(store, { refresh() {} }, { uploadDir: tmp(), maxBytes: 5_242_880, etsEvents: catalog }));
  return { app, store, cookie: `cms_session=${token}` };
}

const ok: EtsEventCatalog = { list: async () => ETS };
const broken: EtsEventCatalog = { list: async () => { throw new Error('ER_NO_SUCH_TABLE'); } };

describe('CMS ets event picker', () => {
  it('the event page offers ets events as a list, the linked one selected and one taken elsewhere disabled', async () => {
    const h = build(ok);
    const a = h.store.createEvent({ name: 'A' });
    const b = h.store.createEvent({ name: 'B' });
    h.store.linkEventToEts(a.id, 'GALA26');
    h.store.linkEventToEts(b.id, 'EXPO26');

    const page = await request(h.app).get(`/cms/events/${a.id}`).set('Cookie', h.cookie).expect(200);
    expect(page.text).toMatch(/<select id="ets_event_code"/);
    expect(page.text).not.toMatch(/<input id="ets_event_code"/);
    expect(page.text).toContain('<option value="GALA26" selected>Gala 2026 — GALA26 — 2026-12-05 18:00</option>');
    expect(page.text).toContain('<option value="EXPO26" disabled>Expo &lt;2026&gt; — EXPO26 — 2026-11-01 09:00 (đã gắn sự kiện khác)</option>');
    expect(page.text).toContain('<option value="">— Chưa gắn —</option>');
  });

  it('a code that is not an ets event is refused with 422 and nothing is linked', async () => {
    const h = build(ok);
    const a = h.store.createEvent({ name: 'A' });
    const res = await request(h.app).post(`/cms/api/events/${a.id}/ets-code`).set('Cookie', h.cookie)
      .send({ etsEventCode: 'GALA2G' });
    expect(res.status).toBe(422);
    expect(h.store.listEvents().find((e) => e.id === a.id)?.etsEventCode).toBeNull();

    await request(h.app).post(`/cms/api/events/${a.id}/ets-code`).set('Cookie', h.cookie)
      .send({ etsEventCode: ' GALA26 ' }).expect(200);
    expect(h.store.listEvents().find((e) => e.id === a.id)?.etsEventCode).toBe('GALA26');
  });

  it('when the ets list cannot be read, linking is refused with 503 and the page says why; unlinking still works', async () => {
    const h = build(broken);
    const a = h.store.createEvent({ name: 'A' });
    h.store.linkEventToEts(a.id, 'GALA26');

    const page = await request(h.app).get(`/cms/events/${a.id}`).set('Cookie', h.cookie).expect(200);
    expect(page.text).toContain('Không đọc được danh sách sự kiện ETS');
    expect(page.text).toContain('<option value="GALA26" selected>GALA26</option>');

    await request(h.app).post(`/cms/api/events/${a.id}/ets-code`).set('Cookie', h.cookie)
      .send({ etsEventCode: 'EXPO26' }).expect(503);
    expect(h.store.listEvents().find((e) => e.id === a.id)?.etsEventCode).toBe('GALA26');

    await request(h.app).post(`/cms/api/events/${a.id}/ets-code`).set('Cookie', h.cookie)
      .send({ etsEventCode: null }).expect(200);
    expect(h.store.listEvents().find((e) => e.id === a.id)?.etsEventCode).toBeNull();
  });

  it('the catalog reads the VIEW read-only and trims codes', async () => {
    const sql: string[] = [];
    const pool = {
      query: async (q: string) => {
        sql.push(q);
        return [[{ id: 7, event_code: ' GALA26 ', name: 'Gala', start_time: null }]];
      },
    };
    const catalog = createEtsEventCatalog({ host: 'h', port: 1, database: 'photobooth', user: 'u', password: 'p' }, () => pool);
    expect(await catalog.list()).toEqual([{ id: 7, eventCode: 'GALA26', name: 'Gala', startTime: null }]);
    expect(sql[0]).toMatch(/^SELECT id, event_code, name, start_time FROM ets_events /);
  });
});

describe('CMS event list TV address', () => {
  it('each event links its own TV address and the copy no longer claims one address fits every event', async () => {
    const h = build(ok);
    const a = h.store.createEvent({ name: 'A' });
    const list = await request(h.app).get('/cms/events').set('Cookie', h.cookie).expect(200);
    expect(list.text).toContain(`href="/display-screen?event=${a.id}"`);
    expect(list.text).not.toContain('Địa chỉ giống nhau cho mọi sự kiện');
  });
});
