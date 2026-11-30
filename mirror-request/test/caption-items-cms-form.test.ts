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
import { captionSeed, CAPTION_ITEM_CAPS } from '../src/cms/cmsEventPages';
import { resolveCaptions } from '../src/display/resolveCaptions';

/** D999.2-13: the caption repeater. */
const WHITELISTED_IP = '10.0.0.5';
const tmpDirs: string[] = [];
const openStores: LocalStore[] = [];

function makeTmpDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

function build() {
  const store = new LocalStore(path.join(makeTmpDir('gsd-caption-form-'), 'test.sqlite'));
  openStores.push(store);
  const app = express();
  app.use((req, _res, next) => {
    Object.defineProperty(req, 'ip', { value: WHITELISTED_IP, configurable: true });
    next();
  });
  const sessions = createSessionStore();
  const token = sessions.create('operator');
  app.use('/cms', createCmsIpGate([WHITELISTED_IP]), express.urlencoded({ extended: false }), express.json(),
    createRequireSession(sessions, 'cms_session'),
    createCmsEventRoutes(store, NOOP_RUNTIME, { uploadDir: makeTmpDir('gsd-caption-form-up-'), maxBytes: 5_242_880 }));
  return { app, cookie: `cms_session=${token}`, store };
}

afterEach(() => {
  while (openStores.length) { try { openStores.pop()?.close(); } catch { /* closed */ } }
  while (tmpDirs.length) fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

type Harness = ReturnType<typeof build>;

async function newEvent(h: Harness): Promise<string> {
  const res = await request(h.app).post('/cms/api/events').set('Cookie', h.cookie).send({ name: 'Sự kiện' });
  return res.body.id as string;
}

function form(h: Harness, id: string) {
  return request(h.app).get(`/cms/events/${id}`).set('Cookie', h.cookie);
}

/**
 * Counts rows inside #captionList only. A naive count of `data-cap-row` over
 * the whole page also picks up the hidden <template> row and the several
 * selector strings in the page script, which is how this helper first read 8
 * rows for a two-caption event.
 */
function rowCount(html: string): number {
  const start = html.indexOf('<div id="captionList">');
  expect(start, 'the repeater container must be rendered').toBeGreaterThan(-1);
  const list = html.slice(start, html.indexOf('<button type="button" class="ghost" id="captionAdd"', start));
  return (list.match(/class="caption-row" data-cap-row/g) ?? []).length;
}

function hiddenValue(html: string): unknown {
  const m = html.match(/id="caption_items" name="caption_items" value="([^"]*)"/);
  expect(m, 'the hidden caption_items field must be rendered').toBeTruthy();
  const decoded = m![1]
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return JSON.parse(decoded);
}

describe('caption repeater — what the operator first sees', () => {
  it('renders one row per stored caption, with its own controls', async () => {
    const h = build();
    const id = await newEvent(h);
    await request(h.app).post(`/cms/api/events/${id}`).set('Cookie', h.cookie).send({
      caption_items: JSON.stringify([
        { text: 'Câu một', position: 'top-center' },
        { text: 'Câu hai', enabled: false, font: 'lora', size: 130, weight: 4, css: 'opacity:.7' },
      ]),
    }).expect(200);

    const res = await form(h, id);
    expect(rowCount(res.text)).toBe(2);
    expect(res.text).toContain('Câu một');
    expect(res.text).toContain('Câu hai');
    // Each row carries the full control set, not just the text.
    for (const attr of ['data-cap-text', 'data-cap-enabled', 'data-cap-position', 'data-cap-font', 'data-cap-size', 'data-cap-weight', 'data-cap-css']) {
      expect(res.text, `${attr} must be present`).toContain(attr);
    }
    expect(hiddenValue(res.text)).toEqual([
      { text: 'Câu một', position: 'top-center' },
      { text: 'Câu hai', enabled: false, font: 'lora', size: 130, weight: 4, css: 'opacity:.7' },
    ]);
  });

  it('seeds the repeater from guest_name_template when no item list exists yet', async () => {
    const h = build();
    const id = await newEvent(h);
    await request(h.app).post(`/cms/api/events/${id}`).set('Cookie', h.cookie).send({
      guest_name_template: 'Chúc mừng {guest_name}\n\n  Rực rỡ quá  \nCảm ơn bạn',
      caption_position: 'top-right',
    }).expect(200);

    const res = await form(h, id);
    // Showing an empty list here would tell the operator they have no captions
    // while the TV is showing three, and the first save would wipe them.
    expect(rowCount(res.text)).toBe(3);
    expect(hiddenValue(res.text)).toEqual([
      { text: 'Chúc mừng {guest_name}' },
      { text: 'Rực rỡ quá' },
      { text: 'Cảm ơn bạn' },
    ]);
  });

  it('seeds exactly what the display would render from the same event', () => {
    const h = build();
    const cfg = { ...h.store.getActiveEventConfig(), captionItems: [], guestNameTemplate: 'Một\n\n  Hai  \nBa', captionPosition: 'middle-left' as const };
    // The two derivations answer different questions — what to SHOW an
    // operator versus what to SEND a screen — but they must agree here, or
    // the form and the TV disagree about how many captions exist.
    expect(captionSeed(cfg).map((i) => i.text)).toEqual(resolveCaptions(cfg).map((c) => c.text));
  });
});

describe('caption repeater — operator guidance and caps', () => {
  it('states the brace restriction in operator language, not as a validator error', async () => {
    const h = build();
    const res = await form(h, await newEvent(h));
    expect(res.text).toContain('Chỉ ghi các khai báo CSS');
    expect(res.text).toContain('Trọng số chỉ có tác dụng khi chọn Ngẫu nhiên');
    expect(res.text).toContain(`Tối đa ${CAPTION_ITEM_CAPS.items} mẫu`);
  });

  it('renders the per-item caps as attributes as well as enforcing them server-side', async () => {
    const h = build();
    const res = await form(h, await newEvent(h));
    expect(res.text).toContain(`maxlength="${CAPTION_ITEM_CAPS.text}"`);
    expect(res.text).toContain(`maxlength="${CAPTION_ITEM_CAPS.css}"`);
    // The attribute is a courtesy; caption-items-validator.test.ts holds the
    // server-side proof for the same numbers.
  });

  it('ships a hidden row template so "add" needs no markup built in script', async () => {
    const h = build();
    const res = await form(h, await newEvent(h));
    expect(res.text).toContain('<template id="captionTemplate">');
    expect(res.text).toContain('data-cap-add');
  });

  it('no longer exposes the newline textarea it replaced', async () => {
    const h = build();
    const res = await form(h, await newEvent(h));
    expect(res.text).not.toContain('name="guest_name_template"');
    // The column and its fallback role survive (D999.2-02) — only the control
    // is gone.
    expect(h.store.getEventConfig(await newEvent(h))!.guestNameTemplate).toBe('{guest_name}');
  });
});
