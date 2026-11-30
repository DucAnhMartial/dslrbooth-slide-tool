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

// A CMS event IS an ets_web event: it is added by picking from ets_web's own
// list (VIEW photobooth.ets_events), never created free-hand and linked later.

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

describe('CMS add event from ets', () => {
  it('the add page lists ets events, one already added disabled, and has no free-text name', async () => {
    const h = build(ok);
    await request(h.app).post('/cms/api/events').set('Cookie', h.cookie).send({ etsEventCode: 'EXPO26' }).expect(201);

    const page = await request(h.app).get('/cms/events/new').set('Cookie', h.cookie).expect(200);
    expect(page.text).toMatch(/<select id="ets_event_code"/);
    expect(page.text).not.toMatch(/<input id="name"/);
    expect(page.text).toContain('<option value="GALA26">Gala 2026 — GALA26 — 2026-12-05 18:00</option>');
    expect(page.text).toContain('<option value="EXPO26" disabled>Expo &lt;2026&gt; — EXPO26 — 2026-11-01 09:00 (đã thêm)</option>');
  });

  it('picking an ets event creates the event already linked, named after ets', async () => {
    const h = build(ok);
    const res = await request(h.app).post('/cms/api/events').set('Cookie', h.cookie).send({ etsEventCode: ' GALA26 ' });
    expect(res.status).toBe(201);
    const ev = h.store.listEvents().find((e) => e.id === res.body.id);
    expect(ev?.name).toBe('Gala 2026');
    expect(ev?.etsEventCode).toBe('GALA26');
  });

  it('refuses an unknown code (422), a code already added (409) and an unreadable list (503), creating nothing', async () => {
    const h = build(ok);
    await request(h.app).post('/cms/api/events').set('Cookie', h.cookie).send({ etsEventCode: 'GALA2G' }).expect(422);
    await request(h.app).post('/cms/api/events').set('Cookie', h.cookie).send({ etsEventCode: 'GALA26' }).expect(201);
    await request(h.app).post('/cms/api/events').set('Cookie', h.cookie).send({ etsEventCode: 'GALA26' }).expect(409);
    await request(h.app).post('/cms/api/events').set('Cookie', h.cookie).send({ name: 'free text' }).expect(400);
    expect(h.store.listEvents()).toHaveLength(1);

    const b = build(broken);
    await request(b.app).post('/cms/api/events').set('Cookie', b.cookie).send({ etsEventCode: 'GALA26' }).expect(503);
    const page = await request(b.app).get('/cms/events/new').set('Cookie', b.cookie).expect(200);
    expect(page.text).toContain('Không đọc được danh sách sự kiện ETS');
    expect(b.store.listEvents()).toHaveLength(0);
  });

  it('the event page shows its ets event read-only; an unlinked event is told to be deleted and re-added', async () => {
    const h = build(ok);
    const res = await request(h.app).post('/cms/api/events').set('Cookie', h.cookie).send({ etsEventCode: 'GALA26' });
    const page = await request(h.app).get(`/cms/events/${res.body.id}`).set('Cookie', h.cookie).expect(200);
    expect(page.text).toContain('Sự kiện ETS: <code>GALA26</code>');
    expect(page.text).not.toMatch(/id="ets_event_code"/);

    const legacy = h.store.createEvent({ name: 'test' });
    const old = await request(h.app).get(`/cms/events/${legacy.id}`).set('Cookie', h.cookie).expect(200);
    expect(old.text).toContain('Chưa gắn sự kiện ETS');
    const list = await request(h.app).get('/cms/events').set('Cookie', h.cookie).expect(200);
    expect(list.text).toContain(`href="/cms/events/${legacy.id}/delete"`);
    expect(list.text).not.toContain(`href="/cms/events/${legacy.id}/open"`);
    expect(list.text).toContain(`href="/cms/events/${res.body.id}/open"`);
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
