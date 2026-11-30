import { NOOP_RUNTIME } from './helpers/cmsBoothLink';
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
import { CAPTION_ITEM_CAPS, FIELD_CAPS } from '../src/cms/cmsEventPages';

/**
 * D999.2-09/D999.2-14: `caption_items` validation, asserted against the
 * SERVER rather than against anything the form renders.
 *
 * The form is a courtesy to the operator; this endpoint is the control. A
 * test that only read the rendered markup would pass against a service with
 * no validation at all — the reasoning cms-event-config.test.ts already
 * states for every other cap on this surface.
 */

const WHITELISTED_IP = '10.0.0.5';
const tmpDirs: string[] = [];
const openStores: LocalStore[] = [];

function makeTmpDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

function build() {
  const store = new LocalStore(path.join(makeTmpDir('gsd-caption-val-'), 'test.sqlite'));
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
    express.urlencoded({ extended: false }),
    express.json(),
    createRequireSession(sessions, 'cms_session'),
    createCmsEventRoutes(store, NOOP_RUNTIME, { uploadDir: makeTmpDir('gsd-caption-val-up-'), maxBytes: 5_242_880 }),
  );
  return { app, cookie: `cms_session=${token}`, store };
}

afterEach(() => {
  while (openStores.length) {
    try { openStores.pop()?.close(); } catch { /* already closed */ }
  }
  while (tmpDirs.length) fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

type Harness = ReturnType<typeof build>;

async function newEvent(h: Harness): Promise<string> {
  const res = await request(h.app).post('/cms/api/events').set('Cookie', h.cookie).send({ name: 'Sự kiện' });
  expect(res.status).toBe(201);
  return res.body.id as string;
}

function save(h: Harness, id: string, items: unknown) {
  return request(h.app)
    .post(`/cms/api/events/${id}`)
    .set('Cookie', h.cookie)
    .send({ caption_items: typeof items === 'string' ? items : JSON.stringify(items) });
}

describe('caption_items validator — accepted shapes (D999.2-04)', () => {
  it('accepts a list carrying every optional member', async () => {
    const h = build();
    const id = await newEvent(h);
    await save(h, id, [
      { text: 'Cảm ơn {guest_name}', enabled: true, position: 'top-center', weight: 3, font: 'lora', size: 120, css: 'letter-spacing:.04em' },
    ]).expect(200);
    expect(h.store.getEventConfig(id)!.captionItems[0]).toEqual({
      text: 'Cảm ơn {guest_name}', enabled: true, position: 'top-center', weight: 3, font: 'lora', size: 120, css: 'letter-spacing:.04em',
    });
  });

  it('accepts an item carrying nothing but text, and stores no invented defaults', async () => {
    const h = build();
    const id = await newEvent(h);
    await save(h, id, [{ text: 'Một câu cố định' }]).expect(200);
    // D999.2-04: absent means INHERIT. Writing enabled/position/weight here
    // would freeze today's event-level values into the item and break the
    // promise that changing the event setting still moves every caption that
    // never overrode it.
    expect(h.store.getEventConfig(id)!.captionItems).toEqual([{ text: 'Một câu cố định' }]);
  });

  it('accepts an empty list as the documented fall-back-to-template state (D999.2-01)', async () => {
    const h = build();
    const id = await newEvent(h);
    await save(h, id, []).expect(200);
    expect(h.store.getEventConfig(id)!.captionItems).toEqual([]);
    await save(h, id, '').expect(200);
    expect(h.store.getEventConfig(id)!.captionItems).toEqual([]);
  });

  it('stores what the validator built, never the caller\'s string', async () => {
    const h = build();
    const id = await newEvent(h);
    await save(
      h, id,
      '[{"text":"  Có khoảng trắng thừa  ","enabled":true,"unknownMember":"phải bị bỏ"}]',
    ).expect(200);
    expect(h.store.getEventConfig(id)!.captionItems).toEqual([{ text: 'Có khoảng trắng thừa', enabled: true }]);
  });
});

describe('caption_items validator — the scope boundary (D999.2-09)', () => {
  it.each([
    ['closing brace', '} body{display:none'],
    ['opening brace', 'color:red; .other{color:blue'],
    ['both braces', '{color:red}'],
  ])('refuses a css value containing a %s', async (_label, css) => {
    const h = build();
    const id = await newEvent(h);
    await save(h, id, [{ text: 'Câu', css }]).expect(400);
    expect(h.store.getEventConfig(id)!.captionItems).toEqual([]);
  });

  it('refuses @import in a per-item css, matching custom_css', async () => {
    const h = build();
    const id = await newEvent(h);
    await save(h, id, [{ text: 'Câu', css: '@import url(https://example.test/x.css)' }]).expect(400);
  });

  it('accepts an ordinary declaration list', async () => {
    const h = build();
    const id = await newEvent(h);
    await save(h, id, [{ text: 'Câu', css: 'color:#fff; text-shadow:0 2px 8px rgba(0,0,0,.6)' }]).expect(200);
  });
});

describe('caption_items validator — caps and enums (D999.2-14)', () => {
  it('refuses more than the item ceiling', async () => {
    const h = build();
    const id = await newEvent(h);
    const at = Array.from({ length: CAPTION_ITEM_CAPS.items }, (_, i) => ({ text: `Câu ${i}` }));
    await save(h, id, at).expect(200);
    await save(h, id, [...at, { text: 'Một câu quá nhiều' }]).expect(400);
  });

  it('refuses an over-length text or css', async () => {
    const h = build();
    const id = await newEvent(h);
    await save(h, id, [{ text: 'a'.repeat(CAPTION_ITEM_CAPS.text) }]).expect(200);
    await save(h, id, [{ text: 'a'.repeat(CAPTION_ITEM_CAPS.text + 1) }]).expect(400);
    await save(h, id, [{ text: 'Câu', css: 'a'.repeat(CAPTION_ITEM_CAPS.css + 1) }]).expect(400);
  });

  it('keeps the per-item caps and the column budget mutually consistent', async () => {
    const h = build();
    const id = await newEvent(h);
    // The per-item caps already BOUND the total: 25 items of 200 text + 500
    // css serialise to roughly 18.2k, inside the 20k column budget. So the
    // total check in the validator is a backstop, not a gate — it cannot be
    // reached through input that is legal item by item.
    //
    // That relationship is the thing worth pinning. Raising text or css
    // without raising FIELD_CAPS.caption_items would start refusing lists the
    // form itself invites an operator to build, and the failure would surface
    // as an unexplained save error rather than as a cap message.
    const maximal = Array.from({ length: CAPTION_ITEM_CAPS.items }, (_, i) => ({
      text: `${i}`.padEnd(CAPTION_ITEM_CAPS.text, 'x'),
      css: 'y'.repeat(CAPTION_ITEM_CAPS.css),
    }));
    expect(JSON.stringify(maximal).length).toBeLessThanOrEqual(FIELD_CAPS.caption_items);
    await save(h, id, maximal).expect(200);
    expect(h.store.getEventConfig(id)!.captionItems).toHaveLength(CAPTION_ITEM_CAPS.items);
  });

  it('refuses an oversized raw body before parsing it', async () => {
    const h = build();
    const id = await newEvent(h);
    // The reachable half of the same budget: a sender is not limited to the
    // canonical form, so the raw string is length-checked before JSON.parse
    // ever allocates from it.
    const padded = `[{"text":"Câu"${' '.repeat(FIELD_CAPS.caption_items)}}]`;
    await save(h, id, padded).expect(400);
    expect(h.store.getEventConfig(id)!.captionItems).toEqual([]);
  });

  it.each([
    ['an unknown position', { text: 'Câu', position: 'centre-ish' }],
    ['an unknown font', { text: 'Câu', font: 'Comic Sans MS' }],
    ['a weight below range', { text: 'Câu', weight: 0 }],
    ['a weight above range', { text: 'Câu', weight: 11 }],
    ['a fractional weight', { text: 'Câu', weight: 1.5 }],
    ['a size below range', { text: 'Câu', size: 10 }],
    ['a size above range', { text: 'Câu', size: 500 }],
    ['a non-boolean enabled', { text: 'Câu', enabled: 'yes' }],
    ['an empty text', { text: '   ' }],
    ['a missing text', { enabled: true }],
  ])('refuses %s', async (_label, item) => {
    const h = build();
    const id = await newEvent(h);
    await save(h, id, [item]).expect(400);
  });

  it.each([
    ['invalid JSON', 'not json at all'],
    ['an object instead of an array', '{"text":"x"}'],
    ['primitives instead of items', '[1,2,3]'],
    ['a nested array', '[[{"text":"x"}]]'],
  ])('refuses %s', async (_label, body) => {
    const h = build();
    const id = await newEvent(h);
    await save(h, id, body).expect(400);
  });
});

describe('caption_items validator — refusal is atomic', () => {
  it('a bad caption list rejects the WHOLE save, leaving every other field untouched', async () => {
    const h = build();
    const id = await newEvent(h);
    await request(h.app).post(`/cms/api/events/${id}`).set('Cookie', h.cookie)
      .send({ idle_heading: 'Tiêu đề hợp lệ' }).expect(200);

    await request(h.app).post(`/cms/api/events/${id}`).set('Cookie', h.cookie)
      .send({ idle_heading: 'Tiêu đề mới', caption_items: '[{"text":"Câu","css":"}hack"}]' })
      .expect(400);

    // The operator must never be left looking at a form that saved half of
    // what they typed.
    expect(h.store.getEventConfig(id)!.idleHeading).toBe('Tiêu đề hợp lệ');
    expect(h.store.getEventConfig(id)!.captionItems).toEqual([]);
  });
});
