import { afterEach, describe, expect, it } from 'vitest';
import http from 'http';
import express from 'express';
import request from 'supertest';
import { WebSocket } from 'ws';
import Database from 'better-sqlite3';
import vm from 'node:vm';
import { renderSlidesPage, SAFE_INSET_MAX_PERCENT, safeInsetFromQuery } from '../src/display/slidesPage';
import { renderDisplayPage } from '../src/display/displayPage';
import { DisplayServer } from '../src/display/displayServer';
import { LocalStore, DEFAULT_EVENT_CONFIG } from '../src/state/localStore';
import { clientIp, isWhitelisted } from '../src/security/ipAllowlist';
import type { QueueService } from '../src/queue/queueService';
import type { AgentServer } from '../src/agent/agentServer';
import type { DisplaySnapshot } from '../src/types';

/**
 * D9-01/D9-02/D9-03/D9-04/D9-05, end to end: the two new `event` columns
 * reach the wire, and `/display-screen?view=slides` renders from them — while
 * the bare route and every unknown `view` value render exactly what they
 * rendered before this phase.
 *
 * The `/display-screen` harness below reproduces app.ts's exact two-handler
 * chain (IP gate, then the view branch) rather than importing `createApp()`
 * wholesale, matching the established idiom in
 * test/display-access-control.test.ts.
 */

let storeCounter = 0;
function uniqueStorePath(): string {
  storeCounter += 1;
  return `./data/test-display-slides-${process.pid}-${Date.now()}-${storeCounter}.sqlite`;
}
const openStores: LocalStore[] = [];
function makeStore(): LocalStore {
  const store = new LocalStore(uniqueStorePath());
  openStores.push(store);
  return store;
}
const openServers: http.Server[] = [];

afterEach(async () => {
  while (openServers.length) {
    const server = openServers.pop();
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  while (openStores.length) {
    try {
      openStores.pop()?.close();
    } catch {
      /* already closed */
    }
  }
});

/** The exact shape of app.ts's `/display-screen` two-handler chain: the IP
 * gate, then the view branch, in that order. */
function buildDisplayScreenApp(whitelist: string[], fakeIp: string): express.Express {
  const app = express();
  app.use((req, _res, next) => {
    Object.defineProperty(req, 'ip', { value: fakeIp, configurable: true });
    next();
  });
  app.get(
    '/display-screen',
    (req, res, next) => {
      const ip = clientIp(req);
      if (!isWhitelisted(ip, whitelist)) {
        return res.status(403).json({ error: 'Forbidden' });
      }
      next();
    },
    (req, res) => {
      res.set('Cache-Control', 'no-store');
      const view = req.query.view;
      if (typeof view === 'string' && view === 'slides') {
        res.type('html').send(renderSlidesPage(safeInsetFromQuery(req.query.safe)));
        return;
      }
      res.type('html').send(renderDisplayPage());
    },
  );
  return app;
}

/** Starts a real DisplayServer and returns the snapshot a freshly-connected
 * client actually receives — the same path a TV takes. */
async function firstSnapshot(store: LocalStore): Promise<DisplaySnapshot> {
  const server = http.createServer();
  openServers.push(server);
  const display = new DisplayServer(
    {
      getQueuePosition: () => undefined,
      getQueueLength: () => store.getQueueLength(),
      getAnnouncement: () => null, getBoothFault: () => undefined,
    } as Partial<QueueService> as QueueService,
    { isAgentOnline: () => true } as Partial<AgentServer> as AgentServer,
    store,
    { displayWhitelist: [], pollIntervalMs: 10_000 },
  );
  display.start(server);
  const port = await new Promise<number>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('missing server address');
      resolve(addr.port);
    });
  });

  const snapshot = await new Promise<DisplaySnapshot>((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/display`);
    ws.once('message', (data) => {
      resolve(JSON.parse(data.toString()).data as DisplaySnapshot);
      ws.close();
    });
    ws.once('error', reject);
  });
  display.stop();
  return snapshot;
}

const SLIDES_HTML = renderSlidesPage();
const DEFAULT_HTML = renderDisplayPage();

class FakeElement {
  className = '';
  textContent = '';
  src = '';
  alt = '';
  children: FakeElement[] = [];
  appendChild(child: FakeElement): FakeElement { this.children.push(child); return child; }
  addEventListener(): void { /* no-op */ }
  setAttribute(): void { /* no-op */ }
}

interface WireCaption { text: string; position: string; weight: number; font: string; size: number; css: string }

/** D999.2-15: what the SERVER now sends — already resolved, already filtered. */
function wire(text: string, over: Partial<WireCaption> = {}): WireCaption {
  return { text, position: 'bottom-left', weight: 1, font: 'system-ui', size: 100, css: '', ...over };
}

/**
 * Evaluates the page's own shotTile AND its own pickCaption in a fake
 * document. Both are sliced from the emitted page rather than reimplemented,
 * so a change to the selection rule cannot pass here while shipping something
 * else to the TV.
 */
function renderedTile(
  captions: WireCaption[],
  photoFit = 'contain',
  photoUrl = 'https://example.test/photo.jpg',
  captionMode = 'sequential',
  captionOrdinal: number | null = null,
): FakeElement {
  const start = SLIDES_HTML.indexOf('function shotTile(');
  const end = SLIDES_HTML.indexOf('\n\n  /* The cross-fade', start);
  const shotTileSource = SLIDES_HTML.slice(start, end);
  const pickStart = SLIDES_HTML.indexOf('function pickCaption(');
  const pickSource = SLIDES_HTML.slice(pickStart, SLIDES_HTML.indexOf('function applyEventConfig', pickStart));
  const captionWeights: number[] = [];
  captions.reduce((running, c) => { captionWeights.push(running + c.weight); return running + c.weight; }, 0);
  const context = {
    document: { createElement: () => new FakeElement() },
    guestNameEnabled: true, captionPosition: 'bottom-left', photoFit, captionMode,
    captions, captionWeights,
    // The page guards on this so a browser without ResizeObserver still
    // renders; null exercises that guard.
    photoSizer: null,
    Math,
  };
  vm.runInNewContext(
    `${pickSource}; ${shotTileSource}; result=shotTile({photoUrl:${JSON.stringify(photoUrl)},name:'An'},null,${captionOrdinal});`,
    context,
  );
  return (context as typeof context & { result: FakeElement }).result;
}

function captionOf(tile: FakeElement): FakeElement {
  const frame = tile.children[0];
  const content = frame.children.find((child) => child.className === 'photo-content')!;
  const overlay = content.children.find((child) => child.className.includes('slide-overlay'))!;
  return overlay.children[0];
}

function renderedCaption(template: string): string {
  return captionOf(renderedTile([wire(template)])).textContent;
}

describe('Slides screen — caption templates are rendered as text, not markup', () => {
  it('replaces every guest-name token and preserves a fixed template', () => {
    expect(renderedCaption('{guest_name} & {guest_name}')).toBe('An & An');
    expect(renderedCaption('Cảm ơn bạn đã đến')).toBe('Cảm ơn bạn đã đến');
  });

  it('walks the list one caption per slide in sequential mode (D999.2-07)', () => {
    const list = [wire('Câu một'), wire('Câu hai'), wire('Câu ba')];
    // The cycle length is the number of captions, not the sum of weights: a
    // given photo position must always show the same sentence.
    const seen = [0, 1, 2, 3, 4].map((i) => captionOf(renderedTile(list, 'contain', 'https://e.test/p.jpg', 'sequential', i)).textContent);
    expect(seen).toEqual(['Câu một', 'Câu hai', 'Câu ba', 'Câu một', 'Câu hai']);
  });

  it('ignores weight in sequential mode and honours it in random mode (D999.2-07)', () => {
    const weighted = [wire('Hiếm', { weight: 1 }), wire('Thường xuyên', { weight: 9 })];
    // Sequential: strictly alternating, weight has no effect at all.
    expect([0, 1, 2, 3].map((i) => captionOf(renderedTile(weighted, 'contain', 'https://e.test/p.jpg', 'sequential', i)).textContent))
      .toEqual(['Hiếm', 'Thường xuyên', 'Hiếm', 'Thường xuyên']);
    // Random: the 9:1 split has to show up. 200 draws makes a false failure
    // vanishingly unlikely without pinning an exact count.
    const draws = Array.from({ length: 200 }, () => captionOf(renderedTile(weighted, 'contain', 'https://e.test/p.jpg', 'random')).textContent);
    const often = draws.filter((t) => t === 'Thường xuyên').length;
    expect(often).toBeGreaterThan(draws.length * 0.7);
    expect(often).toBeLessThan(draws.length);
  });

  it('reads its position from the item, and tags the element with the item index', () => {
    const list = [wire('Trên cùng', { position: 'top-center' }), wire('Dưới đáy', { position: 'bottom-right' })];
    const tile = renderedTile(list, 'contain', 'https://e.test/p.jpg', 'sequential', 1);
    const content = tile.children[0].children.find((c) => c.className === 'photo-content')!;
    const overlay = content.children.find((c) => c.className.includes('slide-overlay'))!;
    expect(overlay.className).toBe('slide-overlay caption-bottom-right');
    // The scope key that ties this element to its generated rule.
    expect(overlay.children[0].className).toBe('shotname cap-1');
  });
});

describe('Slides screen — trusted caption layout and contain_blur composition (D999.1-02..07)', () => {
  it('offers an accessible fullscreen control without entering fullscreen until the operator clicks it', () => {
    expect(SLIDES_HTML).toContain('id="fullscreenToggle"');
    expect(SLIDES_HTML).toContain('Toàn màn hình');
    expect(SLIDES_HTML).toContain('stage.requestFullscreen()');
    expect(SLIDES_HTML).toContain('document.exitFullscreen()');
    expect(SLIDES_HTML).toContain("document.addEventListener('fullscreenchange',updateFullscreenToggle)");
    expect(SLIDES_HTML).toMatch(/<div class="stage" id="stage">\s*<button id="fullscreenToggle"/);
  });

  it('normalizes all three fit values and keeps unknown live values on contain', () => {
    expect(SLIDES_HTML).toMatch(/\['contain','cover','contain_blur'\]\.indexOf\(cfg\.photoFit\)>=0\?cfg\.photoFit:'contain'/);
    expect(SLIDES_HTML).toContain("photoFit==='contain_blur'");
    expect(SLIDES_HTML).not.toContain('custom_css');
  });

  it('applies event custom CSS as style text only and ships a brighter blur plus larger caption default', () => {
    expect(SLIDES_HTML).toContain("eventCustomCss.textContent=typeof cfg.customCss==='string'?cfg.customCss:''");
    expect(SLIDES_HTML).toContain("eventCustomCss.id='eventCustomCss'");
    expect(SLIDES_HTML).toContain('opacity:.94');
    // D999.2-17: the caption is sized against the PHOTO now, not the
    // viewport. --photo-w is published by the ResizeObserver; its var()
    // fallback of 100vw is what a browser without ResizeObserver gets, and it
    // reproduces the old 2.75%-of-viewport slope with a floor that no longer
    // dwarfs a phone. --cap-scale is the per-item size override, 1 by default.
    expect(SLIDES_HTML).toContain('font-size:calc(clamp(.9rem,var(--photo-w,100vw) * .0275,3.25rem) * var(--cap-scale))');
    expect(SLIDES_HTML).toContain('.shotname{--cap-scale:1;');
    // The generated per-caption rules ride their own style element, so an
    // event-config save cannot rebuild the operator's own block underneath.
    expect(SLIDES_HTML).toContain("captionCss.id='captionCss'");
    expect(SLIDES_HTML).toContain('captionCss.textContent=rules');
  });

  it('uses static two-line and nine-position layout tokens, with cover-only contrast', () => {
    expect(SLIDES_HTML).toMatch(/-webkit-line-clamp:2/);
    for (const position of ['top-left', 'top-center', 'top-right', 'middle-left', 'middle-center', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right']) {
      expect(SLIDES_HTML).toContain(`.caption-${position}`);
    }
    expect(SLIDES_HTML).toMatch(/\.fit-cover \.caption-bottom-left[^\n]*linear-gradient/);
  });

  it('creates a decorative blurred img and foreground img with direct, exact adversarial URL properties', () => {
    const adversarialUrl = 'https://example.test/a\" ) ; background:evil( // .jpg';
    const tile = renderedTile([wire('{guest_name}')], 'contain_blur', adversarialUrl);
    const frame = tile.children[0];
    const content = frame.children.find((child) => child.className === 'photo-content')!;
    const blur = frame.children.find((child) => child.className === 'photo-blur')!;
    // The foreground image is a child of the FRAME, not of .photo-content.
    // .photo-content is no longer a wrapper around the photograph: it is the
    // measured rectangle the photograph occupies, and it holds the caption
    // alone. Wrapping the image is what broke its sizing chain - measured in
    // Chromium, a 3600x2400 photo rendered 1279px tall in a 1052px frame and
    // was cropped, because max-height:100% against the wrapper's auto height
    // is treated as none.
    const foreground = frame.children.find((child) => child.className === 'photo-foreground')!;
    expect([blur.src, foreground.src]).toEqual([adversarialUrl, adversarialUrl]);
    expect(content.children.find((child) => child.className.includes('slide-overlay'))).toBeTruthy();
    expect(SLIDES_HTML).toMatch(/\.photo-content\{position:absolute/);
    expect(SLIDES_HTML).toMatch(/\? photoContent : slide\)\.appendChild\(overlay\)/);
    expect(SLIDES_HTML).toMatch(/blur\.src=photo\.photoUrl/);
    expect(SLIDES_HTML).toMatch(/img\.src=photo\.photoUrl/);
    expect(SLIDES_HTML).not.toMatch(/backgroundImage\s*=.*photo\.photoUrl/);
    expect(SLIDES_HTML).not.toMatch(/url\([^)]*photo\.photoUrl/);
    expect(SLIDES_HTML).toMatch(/\.photo-frame \.photo-blur\{[^}]*filter:blur/);
    expect(SLIDES_HTML).toMatch(/\.photo-frame \.photo-foreground\{[^}]*object-fit:contain/);
  });
});

describe('GET /display-screen?view=slides — serves the slides variant, byte for byte', () => {
  it('returns 200 HTML identical to renderSlidesPage()', async () => {
    const app = buildDisplayScreenApp(['198.51.100.5'], '198.51.100.5');
    const res = await request(app).get('/display-screen?view=slides');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('html');
    expect(res.text).toBe(SLIDES_HTML);
  });

  it('the bare route still returns renderDisplayPage() byte for byte (D9-02)', async () => {
    const app = buildDisplayScreenApp(['198.51.100.5'], '198.51.100.5');
    const res = await request(app).get('/display-screen');
    expect(res.status).toBe(200);
    expect(res.text).toBe(DEFAULT_HTML);
  });
});

describe('GET /display-screen — every unknown view value falls back to the default page (D9-03, SC-5)', () => {
  const cases = [
    ['?view=queue', '/display-screen?view=queue'],
    ['?view= (empty)', '/display-screen?view='],
    ['?view=SLIDES (wrong case)', '/display-screen?view=SLIDES'],
    ['?view=slides%20 (trailing space)', '/display-screen?view=slides%20'],
    ['?view=__proto__', '/display-screen?view=__proto__'],
    ['?view=slides&view=queue (repeated param, becomes an array)', '/display-screen?view=slides&view=queue'],
  ] as const;

  it.each(cases)('%s renders the default page byte-for-byte, never the slides page and never an error', async (_label, path) => {
    const app = buildDisplayScreenApp(['198.51.100.5'], '198.51.100.5');
    const res = await request(app).get(path);
    expect(res.status).toBe(200);
    expect(res.text).toBe(DEFAULT_HTML);
    expect(res.text).not.toBe(SLIDES_HTML);
  });
});

describe('GET /display-screen — the allow-list gate applies identically to both variants (T-09-01)', () => {
  function expectForbidden(res: request.Response): void {
    expect(res.status).toBe(403);
    expect(Object.keys(res.body)).toEqual(['error']);
    expect(res.body.error).toBe('Forbidden');
  }

  it('a non-whitelisted peer gets the identical generic 403 for the bare URL and for ?view=slides', async () => {
    const app = buildDisplayScreenApp(['203.0.113.9'], '198.51.100.5');
    const bare = await request(app).get('/display-screen');
    const slides = await request(app).get('/display-screen?view=slides');
    expectForbidden(bare);
    expectForbidden(slides);
    expect(bare.status).toBe(slides.status);
    expect(bare.body).toEqual(slides.body);
  });
});

describe('Slides screen — carries no queue region and no queue metadata of any kind (SC-1, T-09-07)', () => {
  it('renders no aside, no queue list, no sidebar heading, no queue-count copy, no queue-shaped snapshot reference', () => {
    expect(SLIDES_HTML).not.toMatch(/<aside/);
    expect(SLIDES_HTML).not.toContain('id="queue"');
    expect(SLIDES_HTML).not.toContain('queueMeta');
    expect(SLIDES_HTML).not.toContain('Thứ tự tiếp theo');
    expect(SLIDES_HTML).not.toMatch(/upNext|queueLength/);
  });
});

describe('Slides screen — full-bleed photo surface, no per-screen identity, one calibration argument', () => {
  it('renders identically on every call and carries no per-screen identity', () => {
    // This used to assert renderSlidesPage.length === 0. It now takes ONE
    // argument — the overscan inset — and that is a deliberate narrowing, not
    // a loosening: the parameter is a display calibration number, bounded and
    // defaulted to off. What the original assertion was protecting is that no
    // screen IDENTITY (a name, a room, a device id) is baked into the markup,
    // so that is what is asserted here, alongside the byte-stability the
    // argument must not cost us.
    expect(renderSlidesPage()).toBe(SLIDES_HTML);
    expect(renderSlidesPage()).toBe(renderSlidesPage());
    expect(renderSlidesPage(4)).toBe(renderSlidesPage(4));
    // Every default-shaped call, however it is spelled, is byte-identical.
    expect(renderSlidesPage(0)).toBe(SLIDES_HTML);
  });

  it('carries data-view="slides" on the body and no layout_style token', () => {
    expect(SLIDES_HTML).toContain('data-view="slides"');
  });
});

describe('Slides screen — the same self-hosted fonts and no CDN (T-08-SC)', () => {
  const FILES = ['be-vietnam-pro-400', 'be-vietnam-pro-700', 'lora-400', 'lora-700'];

  it('declares exactly four @font-face rules, all four woff2 paths, no CDN link, weights 400/700 only', () => {
    const faces = SLIDES_HTML.match(/@font-face/g) ?? [];
    expect(faces).toHaveLength(4);
    for (const file of FILES) expect(SLIDES_HTML).toContain(`/assets/fonts/${file}.woff2`);
    expect(SLIDES_HTML).not.toMatch(/<link[^>]+href=["']https?:/);
    const weights = new Set([...SLIDES_HTML.matchAll(/font-weight:\s*(\d{3})/g)].map((m) => m[1]));
    expect([...weights].sort()).toEqual(['400', '700']);
  });
});

describe('Slides screen — D-07, a dropped feed never blanks the wall', () => {
  it('never clears the stage on close — the banner is additive to the rendered content', () => {
    const closeHandler = SLIDES_HTML.slice(SLIDES_HTML.indexOf('onclose'), SLIDES_HTML.indexOf('onclose') + 400);
    expect(closeHandler).not.toMatch(/hero\.innerHTML\s*=/);
    expect(closeHandler).not.toMatch(/renderIdle|clearStage/);
  });

  it('declares the reconnect banner copy and a backoff that grows', () => {
    expect(SLIDES_HTML).toContain('Mất kết nối — đang thử kết nối lại…');
    expect(SLIDES_HTML).toMatch(/Math\.min\(/);
    expect(SLIDES_HTML).toMatch(/retryDelay|backoff/i);
  });
});

describe('Slides screen — UI-01, the idle backstop renders in the first bytes', () => {
  it('the server-rendered idle strings equal the shipped defaults and sit inside the stage element', () => {
    const stageStart = SLIDES_HTML.indexOf('class="stage"');
    expect(stageStart).toBeGreaterThan(-1);
    expect(SLIDES_HTML).toContain(`>${DEFAULT_EVENT_CONFIG.idleHeading}<`);
    expect(SLIDES_HTML).toContain(`>${DEFAULT_EVENT_CONFIG.qrCtaText}<`);
    expect(SLIDES_HTML.indexOf(DEFAULT_EVENT_CONFIG.idleHeading)).toBeGreaterThan(stageStart);
    expect(SLIDES_HTML.indexOf(DEFAULT_EVENT_CONFIG.qrCtaText)).toBeGreaterThan(stageStart);
  });

  it('carries no spinner and no error copy in the pre-snapshot markup', () => {
    expect(SLIDES_HTML).not.toMatch(/Đang tải|Lỗi|Không thể tải/);
  });
});

describe('Wire — the two new toggles reach a live WS client (D9-04)', () => {
  it('an active event carries the saved caption configuration to a live slides snapshot', async () => {
    const store = makeStore();
    const event = store.createEvent({ name: 'Sự kiện chú thích' });
    store.updateEvent(event.id, {
      guest_name_template: 'Chào {guest_name}', caption_position: 'top-right', photo_fit: 'cover',
    });
    store.setActiveEvent(event.id);

    const snapshot = await firstSnapshot(store);
    expect(snapshot.eventConfig).toMatchObject({
      guestNameTemplate: 'Chào {guest_name}', captionPosition: 'top-right', photoFit: 'cover',
    });
  });

  it('a freshly created, uncustomized active event reads both toggles ON', async () => {
    const store = makeStore();
    const event = store.createEvent({ name: 'Sự kiện chưa tuỳ chỉnh' });
    store.setActiveEvent(event.id);

    const snapshot = await firstSnapshot(store);
    expect(snapshot.eventConfig.showGuestName).toBe(true);
    expect(snapshot.eventConfig.heroEnabled).toBe(true);
    expect(typeof snapshot.eventConfig.showGuestName).toBe('boolean');
    expect(typeof snapshot.eventConfig.heroEnabled).toBe('boolean');
  });

  it('a brand-new LocalStore on a fresh file has both event columns defaulting to 1', () => {
    const store = makeStore();
    const raw = (store as unknown as { db: { prepare: (sql: string) => { all: () => Array<{ name: string; dflt_value: string }> } } }).db
      .prepare("PRAGMA table_info('event')")
      .all();
    const showGuestName = raw.find((c) => c.name === 'show_guest_name');
    const heroEnabled = raw.find((c) => c.name === 'hero_enabled');
    expect(showGuestName?.dflt_value).toBe('1');
    expect(heroEnabled?.dflt_value).toBe('1');
  });

  it('DEFAULT_EVENT_CONFIG carries both toggles as true', () => {
    expect(DEFAULT_EVENT_CONFIG.showGuestName).toBe(true);
    expect(DEFAULT_EVENT_CONFIG.heroEnabled).toBe(true);
  });

  it('getEventConfig/getActiveEventConfig project both as true for a never-customized event', () => {
    const store = makeStore();
    const event = store.createEvent({ name: 'Sự kiện mặc định' });
    store.setActiveEvent(event.id);

    const byId = store.getEventConfig(event.id);
    expect(byId?.showGuestName).toBe(true);
    expect(byId?.heroEnabled).toBe(true);

    const active = store.getActiveEventConfig();
    expect(active.showGuestName).toBe(true);
    expect(active.heroEnabled).toBe(true);
  });

  it('a column holding 0 projects to false; a column somehow holding NULL projects to the shipped default', () => {
    const store = makeStore();
    const event = store.createEvent({ name: 'Sự kiện đã chỉnh' });
    store.updateEvent(event.id, { show_guest_name: 0, hero_enabled: 0 });
    const off = store.getEventConfig(event.id);
    expect(off?.showGuestName).toBe(false);
    expect(off?.heroEnabled).toBe(false);

    // A genuine NULL is unreachable through this store's own write path —
    // updateEvent()'s SET clause and the column's own NOT NULL constraint
    // both refuse it, which is exactly what makes toEventConfig()'s
    // null-coalescing defence-in-depth rather than a reachable state. Proved
    // directly against a table built with both columns left NULLABLE — the
    // shape a hand-edited or pre-constraint row could carry — rather than
    // asserted against this store's own schema.
    const rawPath = uniqueStorePath();
    const raw = new Database(rawPath);
    raw.exec(`
      CREATE TABLE event (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, logo_url TEXT, background_url TEXT,
        color_dominant TEXT, color_secondary TEXT, color_accent TEXT, color_text TEXT,
        color_text_muted TEXT, font_choice TEXT NOT NULL DEFAULT 'system-ui',
        idle_heading TEXT, idle_sub TEXT, qr_image_url TEXT, qr_cta_text TEXT,
        photo_count INTEGER, photo_duration_ms INTEGER,
        layout_style TEXT NOT NULL DEFAULT 'stage_sidebar',
        show_guest_name INTEGER, hero_enabled INTEGER,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      );
    `);
    const now = Date.now();
    raw
      .prepare(
        `INSERT INTO event (id, name, show_guest_name, hero_enabled, created_at, updated_at)
         VALUES (?, ?, NULL, NULL, ?, ?)`,
      )
      .run('evt-null-toggle', 'Sự kiện NULL', now, now);
    raw.close();

    // Reopening through LocalStore: migrate() sees both columns already
    // present via PRAGMA table_info and skips the ALTER, so they stay
    // nullable and the seeded row's NULLs survive untouched.
    const reopened = new LocalStore(rawPath);
    openStores.push(reopened);
    const nulled = reopened.getEventConfig('evt-null-toggle');
    expect(nulled?.showGuestName).toBe(true);
    expect(nulled?.heroEnabled).toBe(true);
  });
});

/**
 * D9-04, Task 3: both toggles are EVENT configuration, so the slides screen
 * honours them exactly as the default screen does — this is the slides-side
 * half of that proof; test/display-default-view-regression.test.ts carries
 * the default-page half.
 */
describe('Slides screen — D9-04, both toggles honoured (hero takeover + guest name)', () => {
  it('derives the hero-takeover flag by explicit comparison against false, and gates the takeover branch on it', () => {
    // An absent field must mean ON — `!== false`, never a truthiness test —
    // so a snapshot from a not-yet-restarted server keeps today's behaviour.
    expect(SLIDES_HTML).toMatch(/heroTakeoverEnabled\s*=\s*cfg\.heroEnabled\s*!==\s*false/);
    expect(SLIDES_HTML).toMatch(/if\s*\(\s*heroTakeoverEnabled\s*&&\s*data\.justCaptured\s*\)/);
  });

  it('derives the guest-name flag the same way, and appends the name element only when it is set', () => {
    expect(SLIDES_HTML).toMatch(/guestNameEnabled\s*=\s*cfg\.showGuestName\s*!==\s*false/);
    const shotTileFn = SLIDES_HTML.slice(SLIDES_HTML.indexOf('function shotTile'));
    const shotTileBody = shotTileFn.slice(0, shotTileFn.indexOf('/* D-10/D-12 slideshow state'));
    expect(shotTileBody).toMatch(/if\s*\(\s*guestNameEnabled\s*\)\s*\{[\s\S]{0,900}shotname/);
  });
});

describe('Wire — both toggles, applied at the buildSnapshot() level (D9-04)', () => {
  /** Reaches the private builder directly, exactly as
   * display-hero-moment.test.ts's snapshotOf() does. */
  function snapshotOf(display: DisplayServer): DisplaySnapshot {
    return (display as unknown as { buildSnapshot(): DisplaySnapshot }).buildSnapshot();
  }
  function makeQueue(store: LocalStore): Partial<QueueService> {
    return {
      getQueuePosition: () => undefined,
      getQueueLength: () => store.getQueueLength(),
      getAnnouncement: () => null, getBoothFault: () => undefined,
    };
  }
  function makeAgent(): Partial<AgentServer> {
    return { isAgentOnline: () => true };
  }

  it('with hero_enabled off, justCaptured is still populated and the same photo heads the rotation array', () => {
    const store = makeStore();
    const event = store.createEvent({ name: 'Sự kiện tắt hero' });
    store.setActiveEvent(event.id);
    store.updateEvent(event.id, { hero_enabled: 0 });
    store.recordEventPhoto({
      jobId: 'job-hero-off',
      eventId: event.id,
      guestName: 'Khách vừa chụp',
      photoUrl: 'https://fotoshare.co/i/hero-off',
      capturedAt: Date.now(),
    });

    const display = new DisplayServer(makeQueue(store) as QueueService, makeAgent() as AgentServer, store, {
      heroMomentDurationMs: 12_000,
    });
    const snapshot = snapshotOf(display);

    // The wire is unaffected by the toggle — buildSnapshot() never reads it.
    // The rendering DECISION to skip the takeover is the page's, proved
    // above by the SLIDES_HTML guard regex; the human-visible half of this
    // claim (no takeover actually drawn) is judged by plan 09-02's gate.
    expect(snapshot.justCaptured).not.toBeNull();
    expect(snapshot.eventConfig.heroEnabled).toBe(false);
    expect(snapshot.photos[0]?.photoUrl).toBe('https://fotoshare.co/i/hero-off');
  });

  it('with show_guest_name off, the wire still carries the name — only the page decides not to draw it', () => {
    const store = makeStore();
    const event = store.createEvent({ name: 'Sự kiện tắt tên' });
    store.setActiveEvent(event.id);
    store.updateEvent(event.id, { show_guest_name: 0 });
    store.recordEventPhoto({
      jobId: 'job-name-off',
      eventId: event.id,
      guestName: 'Khách ẩn tên',
      photoUrl: 'https://fotoshare.co/i/name-off',
      capturedAt: Date.now() - 3_600_000, // outside the hero window
    });

    const display = new DisplayServer(makeQueue(store) as QueueService, makeAgent() as AgentServer, store, {
      heroMomentDurationMs: 12_000,
    });
    const snapshot = snapshotOf(display);

    expect(snapshot.eventConfig.showGuestName).toBe(false);
    expect(snapshot.photos[0]?.name).toBe('Khách ẩn tên');
  });
});

// ---------------------------------------------------------------------------
// Plan 09-02 Task 2 — the cross-page invariant block.
//
// slidesPage.ts is a deliberately STANDALONE duplicate of displayPage.ts
// (09-01's summary records why: the cheapest way to guarantee the bare route
// never changes is to not restructure it). That duplication is only an
// acceptable trade because drift between the two files on anything they must
// never disagree about fails HERE, in a red suite, rather than on a wall.
// This block is that compensating control.
// ---------------------------------------------------------------------------

describe('Cross-page invariant — the two screens cannot drift on what they must never disagree on', () => {
  const FONT_FILES = ['be-vietnam-pro-400', 'be-vietnam-pro-700', 'lora-400', 'lora-700'];

  it('both pages declare the identical four self-hosted font file paths', () => {
    for (const file of FONT_FILES) {
      const fontPath = `/assets/fonts/${file}.woff2`;
      expect(SLIDES_HTML).toContain(fontPath);
      expect(DEFAULT_HTML).toContain(fontPath);
    }
  });

  function applierProperties(html: string): string[] {
    const applier = html.slice(html.indexOf('function applyEventConfig'));
    const body = applier.slice(0, applier.indexOf('function getInitials'));
    return [...body.matchAll(/setProperty\('([^']+)'/g)].map((m) => m[1]);
  }

  it('both config appliers write the exact same set of custom properties, and only event-scoped ones', () => {
    const slidesProps = applierProperties(SLIDES_HTML);
    const defaultProps = applierProperties(DEFAULT_HTML);
    expect(slidesProps.length).toBeGreaterThan(0);
    expect([...slidesProps].sort()).toEqual([...defaultProps].sort());
    for (const property of slidesProps) {
      expect(property.startsWith('--event-')).toBe(true);
    }
  });

  it('both pages declare the same reconnect banner copy and a backoff that grows', () => {
    const banner = 'Mất kết nối — đang thử kết nối lại…';
    expect(SLIDES_HTML).toContain(banner);
    expect(DEFAULT_HTML).toContain(banner);
    expect(SLIDES_HTML).toMatch(/Math\.min\(/);
    expect(DEFAULT_HTML).toMatch(/Math\.min\(/);
    expect(SLIDES_HTML).toMatch(/retryDelay/);
    expect(DEFAULT_HTML).toMatch(/retryDelay/);
  });

  it('neither page links an external stylesheet or font host of any kind', () => {
    for (const html of [SLIDES_HTML, DEFAULT_HTML]) {
      expect(html).not.toContain('fonts.googleapis.com');
      expect(html).not.toContain('fonts.gstatic.com');
      expect(html).not.toMatch(/cdn\./);
      expect(html).not.toMatch(/<link[^>]+href=["']https?:/);
    }
  });
});

// ---------------------------------------------------------------------------
// Plan 09-02 Task 2 — the design pass, as REVISED at the human gate. The
// executor's first cut (full-bleed photo, name over a scrim) was judged by
// the operator on 2026-08-13 — "ảnh đang bị to quá", then "slide ở phase
// trước (port 3002 cũ) kiểu như thế ok hơn" — so the shipped design is the
// default screen's own stage tile: bounded flat card, name BELOW the photo
// in theme ink at display size. These cases pin the operator's version;
// the scrim assertions they replace pinned a design that no longer exists.
// The default page's own half of D1/D5 (09-01's coverage table) is
// unaffected — this file is not touched by this plan's design pass.
// ---------------------------------------------------------------------------

describe('Slides screen — the design pass, third operator revision (UI-01, SC-1)', () => {
  // The shipped design is web-slide's slideshow stage — the reference the
  // operator finally named at the 09-02 gate ("ở phase trước ... UI slide đó
  // đẹp hơn"), whose source D-08 kept in git as layout reference. These pins
  // hold the pieces that design owes its polish to; the bounded-card pins
  // they replace guarded a design that no longer exists.
  it('stacks slides as cross-fading layers on a fixed black stage', () => {
    expect(SLIDES_HTML).toMatch(/\.stage\{[^}]*background:#000/);
    expect(SLIDES_HTML).toMatch(/\.slide\{[^}]*transition:opacity/);
    expect(SLIDES_HTML).toMatch(/\.slide\.active\{opacity:1\}/);
    // Was `.slide img{...object-fit:contain}`. The blanket rule is gone: the
    // foreground image is now sized explicitly against the frame, and the
    // decorative blur deliberately overflows it, so one rule covering every
    // img in a slide could only be right for one of them.
    expect(SLIDES_HTML).toMatch(/\.photo-frame \.photo-foreground\{[^}]*object-fit:contain/);
    expect(SLIDES_HTML).toMatch(/\.photo-frame \.photo-foreground\{[^}]*inset:0;width:100%;height:100%/);
  });

  it('draws the name small over a bottom gradient, fixed white — never at display size', () => {
    expect(SLIDES_HTML).toMatch(/\.slide-overlay\{[^}]*linear-gradient\(to top/);
    expect(SLIDES_HTML).toMatch(/\.shotname\{[^}]*overflow-wrap:anywhere/);
    expect(SLIDES_HTML).toMatch(/\.shotname\{[^}]*color:#fff/);
    expect(SLIDES_HTML).not.toMatch(/\.shotname\{[^}]*var\(--t-display\)/);
  });

  it('the name rides the overlay inside the layer, gated by the toggle', () => {
    const shotTileFn = SLIDES_HTML.slice(SLIDES_HTML.indexOf('function shotTile'));
    const shotTileBody = shotTileFn.slice(0, shotTileFn.indexOf('function showLayer'));
    expect(shotTileBody).toMatch(/if\s*\(\s*guestNameEnabled\s*\)\s*\{[\s\S]{0,900}slide-overlay/);
    expect(shotTileBody).toMatch(/overlay\.appendChild\(name\)/);
  });

  it('the outgoing layer is removed only after the fade completes — no black gap between photos', () => {
    const showLayerFn = SLIDES_HTML.slice(SLIDES_HTML.indexOf('function showLayer'));
    const showLayerBody = showLayerFn.slice(0, showLayerFn.indexOf('function drawDots'));
    expect(showLayerBody).toMatch(/setTimeout\([\s\S]{0,120}removeChild\(previous\)/);
  });

  it('uses only clamp() sizing and only the two permitted weights', () => {
    expect(SLIDES_HTML).toMatch(/clamp\(/);
    const weights = new Set([...SLIDES_HTML.matchAll(/font-weight:\s*(\d{3})/g)].map((m) => m[1]));
    expect([...weights].sort()).toEqual(['400', '700']);
  });

  it('carries the fixed destructive hex, and the hex never appears inside the config applier body', () => {
    expect(SLIDES_HTML).toContain('#a33127');
    const applier = SLIDES_HTML.slice(SLIDES_HTML.indexOf('function applyEventConfig'));
    const applierBody = applier.slice(0, applier.indexOf('function getInitials'));
    expect(applierBody).not.toContain('#a33127');
  });

  it('renders the Agent-offline signal hidden by default, in the fixed destructive colour, never a --event-* property', () => {
    expect(SLIDES_HTML).toMatch(/<div id="agentOffline"[^>]*hidden>/);
    const agentRule = SLIDES_HTML.slice(SLIDES_HTML.indexOf('#agentOffline{'));
    const ruleBody = agentRule.slice(0, agentRule.indexOf('}'));
    expect(ruleBody).toContain('#a33127');
    expect(ruleBody).not.toMatch(/var\(--event-/);
  });

  it('re-derives the Agent-offline flag by explicit comparison against false, every render() call', () => {
    expect(SLIDES_HTML).toMatch(/agentOffline\.hidden\s*=\s*data\.agentOnline\s*!==\s*false/);
  });

  it('composes the idle state for a single centred column, distinct from the hero/slideshow branches', () => {
    // Third design revision: idle is now its own cross-fade LAYER carrying
    // idle-compose, themed by the event (the one state where the theme
    // paints the surface), rather than a class toggled on a shared hero
    // element. The property pinned is the same: idle is a deliberately
    // composed centred state, not a leftover.
    expect(SLIDES_HTML).toMatch(/\.idle-compose\{[^}]*text-align:center/);
    expect(SLIDES_HTML).toMatch(/class="slide active idle-compose"/);
    expect(SLIDES_HTML).toMatch(/layer\.className='slide idle-compose'/);
  });
});

/**
 * The whole inline <script> of each room screen must PARSE. Every other test
 * in this file slices out one function and evaluates it in isolation, which is
 * precise but blind to exactly one failure: a page whose script is a syntax
 * error from its first byte. That page still returns 200 with all its markup,
 * still passes every structural assertion, and never executes a line — so the
 * TV sits on the server-rendered idle backstop forever, looking like an empty
 * database rather than a broken build.
 *
 * That is not hypothetical. `rules+='...}\n'` inside these template literals
 * emitted a REAL newline into the string, cutting it in half; the page shipped,
 * and no sliced-function test could see it. This parses what the browser
 * parses.
 */
describe('Both room screens — the emitted script parses as JavaScript', () => {
  function inlineScripts(html: string): string[] {
    const out: string[] = [];
    const re = /<script>([\s\S]*?)<\/script>/g;
    for (let m = re.exec(html); m; m = re.exec(html)) out.push(m[1]);
    return out;
  }

  for (const [label, html] of [['slides', SLIDES_HTML], ['default', DEFAULT_HTML]] as const) {
    it(`compiles every inline script on the ${label} screen`, () => {
      const scripts = inlineScripts(html);
      expect(scripts.length).toBeGreaterThan(0);
      // `new vm.Script()` compiles without running: a parse error throws here,
      // and nothing in the page's own bootstrap (WebSocket, timers, DOM) runs.
      for (const source of scripts) expect(() => new vm.Script(source)).not.toThrow();
    });
  }

  it('emits the per-caption rules as one rule per line, not one broken string', () => {
    // The specific regression: the separator has to survive into the page as
    // an ESCAPE, so the emitted source contains a backslash-n, never a break.
    const line = SLIDES_HTML.split('\n').find((l) => l.includes(".shotname.cap-'+j+'{"));
    expect(line).toBeDefined();
    expect(line).toContain("+'}\\n'");
  });
});

/**
 * Overscan compensation. The knob exists because a rented projector's menu is
 * sometimes locked; it costs photo size on every correctly-configured screen,
 * so the contract worth pinning is that it is OFF unless someone asks for it,
 * BOUNDED when they do, and incapable of carrying anything but a number into
 * the stylesheet.
 */
describe('Slides screen — the overscan safe inset (per screen, off by default)', () => {
  function stageRule(html: string): string {
    const line = html.split('\n').find((l) => l.includes('.stage{position:fixed'));
    expect(line).toBeDefined();
    return line as string;
  }

  it('renders a zero inset when nothing asks for one', () => {
    expect(stageRule(renderSlidesPage())).toContain('--stage-safe:0%');
    // The layer reads the variable rather than hard-coding inset:0, so the
    // knob is one declaration away and the default costs nothing.
    expect(SLIDES_HTML).toContain('.slide{position:absolute;inset:var(--stage-safe,0px)');
  });

  it('emits the requested inset and clamps it at both ends', () => {
    expect(stageRule(renderSlidesPage(4))).toContain('--stage-safe:4%');
    expect(stageRule(renderSlidesPage(SAFE_INSET_MAX_PERCENT + 40))).toContain(
      `--stage-safe:${SAFE_INSET_MAX_PERCENT}%`,
    );
    expect(stageRule(renderSlidesPage(-8))).toContain('--stage-safe:0%');
  });

  it('cannot be made to carry anything but a number into the stylesheet', () => {
    // A caller that ever forwards raw text must not be able to close the
    // declaration or open a rule of its own.
    for (const hostile of ['4%}body{display:none', '0;--x:url(javascript:1)', 'NaN', '']) {
      const rule = stageRule(renderSlidesPage(hostile as unknown as number));
      expect(rule).toContain('--stage-safe:0%');
      expect(rule).not.toContain('body{');
      expect(rule).not.toContain('javascript:');
    }
  });

  it('accepts ?safe= only as a bare one-or-two-digit number, on the slides view only', async () => {
    const app = buildDisplayScreenApp(['127.0.0.1'], '127.0.0.1');
    const cases: Array<[string, string]> = [
      ['?view=slides&safe=4', '--stage-safe:4%'],
      ['?view=slides&safe=99', `--stage-safe:${SAFE_INSET_MAX_PERCENT}%`],
      // Rejected shapes all fall back to the default rather than erroring.
      ['?view=slides&safe=-2', '--stage-safe:0%'],
      ['?view=slides&safe=4.5', '--stage-safe:0%'],
      ['?view=slides&safe=4%25%7Dbody%7Bdisplay:none', '--stage-safe:0%'],
      // Express parses a repeated param as an array, which the typeof guard drops.
      ['?view=slides&safe=4&safe=6', '--stage-safe:0%'],
      ['?view=slides', '--stage-safe:0%'],
    ];
    for (const [query, expected] of cases) {
      const res = await request(app).get(`/display-screen${query}`).expect(200);
      expect(stageRule(res.text), query).toContain(expected);
    }
    // The default screen has no stage inset and must not grow one.
    const plain = await request(app).get('/display-screen?safe=8').expect(200);
    expect(plain.text).not.toContain('--stage-safe');
  });
});

/**
 * A room screen is reloaded by a person on a ladder, if at all. A cached copy
 * of this page therefore outlives any deploy that fixes it — which is exactly
 * what happened once already: a broken build reached a TV, the fix shipped,
 * and the TV kept drawing the broken copy.
 */
describe('Both room screens — the HTML is never stored by the browser', () => {
  it('sends Cache-Control: no-store on both variants', async () => {
    const app = buildDisplayScreenApp(['127.0.0.1'], '127.0.0.1');
    for (const query of ['?view=slides', '']) {
      const res = await request(app).get(`/display-screen${query}`).expect(200);
      // no-store, not no-cache: no-cache still writes the response to disk and
      // only promises to revalidate, which an offline moment can undo.
      expect(res.headers['cache-control'], query).toBe('no-store');
    }
  });
});

/**
 * The photo box, pinned by arithmetic rather than by markup.
 *
 * This is the defect that made a composed photo-booth template lose its
 * border on the wall. Measured in Chromium (Electron 43, 1919x1052 viewport,
 * the event's real 3600x2400 photograph) BEFORE the fix:
 *
 *   frame 1919x1052   img 1919x1279 at y=-114   -> 227px cropped by
 *                                                  overflow:hidden
 *   img computed max-height: "100%", computed height: 1279.33px
 *
 * `max-height:100%` was present and inert, because .photo-content wrapped the
 * image with an auto height and CSS treats a percentage max-height against an
 * indefinite containing block as `none`. The same run showed --photo-w
 * reporting 1919px - the whole frame - so D999.2-17's "size the caption to the
 * photo" had never actually been sizing to the photo.
 *
 * AFTER: img 1919x1052 at y=0 (no overflow at all), .photo-content
 * 1578x1052 at x=171, --photo-w 1578px, caption 43.4px instead of 52px.
 *
 * measureFrame is sliced from the emitted page rather than reimplemented, so
 * the numbers below are the ones the TV computes.
 */
describe('Slides screen — the photo box is measured, not inferred from the box model', () => {
  interface Measured { left: string; top: string; width: string; height: string; photoW: string }

  function measure(
    natural: { w: number; h: number },
    frameBox: { w: number; h: number },
    frameClass = 'photo-frame fit-contain-blur',
  ): Measured {
    const start = SLIDES_HTML.indexOf('function measureFrame(');
    const source = SLIDES_HTML.slice(start, SLIDES_HTML.indexOf('function remeasure(', start));
    const style: Record<string, string> = {};
    const content = {
      style: {
        get left() { return style.left; }, set left(v: string) { style.left = v; },
        get top() { return style.top; }, set top(v: string) { style.top = v; },
        get width() { return style.width; }, set width(v: string) { style.width = v; },
        get height() { return style.height; }, set height(v: string) { style.height = v; },
        setProperty(name: string, value: string) { style[name] = value; },
      },
    };
    const img = { naturalWidth: natural.w, naturalHeight: natural.h };
    const frame = {
      className: frameClass,
      clientWidth: frameBox.w,
      clientHeight: frameBox.h,
      querySelector: (sel: string) => (sel === '.photo-foreground' ? img : content),
    };
    const context = { Math, frame };
    vm.runInNewContext(`${source}; measureFrame(frame);`, context);
    return {
      left: style.left, top: style.top, width: style.width, height: style.height,
      photoW: style['--photo-w'],
    };
  }

  it('reproduces the Chromium measurement for the event photo on a 16:9 stage', () => {
    const m = measure({ w: 3600, h: 2400 }, { w: 1919, h: 1052 });
    // 1919/3600 = 0.533, 1052/2400 = 0.438 -> height-limited.
    expect(m.width).toBe('1578px');
    expect(m.height).toBe('1052px');
    expect(m.left).toBe('170.5px');
    expect(m.top).toBe('0px');
    expect(m.photoW).toBe('1578px');
  });

  it('never lets the box exceed the frame, whatever the aspect ratio', () => {
    // A wide panorama is width-limited; a tall strip is height-limited. The
    // old box model got the second case wrong by 227px on a 4x6.
    for (const natural of [
      { w: 3600, h: 2400 }, { w: 2400, h: 3600 }, { w: 3600, h: 1200 },
      { w: 1200, h: 3600 }, { w: 1919, h: 1052 }, { w: 100, h: 100 },
    ]) {
      const m = measure(natural, { w: 1919, h: 1052 });
      const w = parseFloat(m.width);
      const h = parseFloat(m.height);
      expect(w, JSON.stringify(natural)).toBeLessThanOrEqual(1919);
      expect(h, JSON.stringify(natural)).toBeLessThanOrEqual(1052);
      // The aspect ratio of the box is the aspect ratio of the photograph:
      // the caption sits on the picture, never on the black beside it.
      expect(w / h).toBeCloseTo(natural.w / natural.h, 3);
      // And it is centred: equal bars on both sides.
      expect(parseFloat(m.left)).toBeCloseTo((1919 - w) / 2, 3);
      expect(parseFloat(m.top)).toBeCloseTo((1052 - h) / 2, 3);
    }
  });

  it('gives cover the whole frame, because that is what cover means', () => {
    const m = measure({ w: 3600, h: 2400 }, { w: 1919, h: 1052 }, 'photo-frame fit-cover');
    expect([m.left, m.top, m.width, m.height]).toEqual(['0px', '0px', '1919px', '1052px']);
  });

  it('falls back to the whole frame while the file has not decoded yet', () => {
    // naturalWidth is 0 until decode. A caption parked at 0x0 in the corner
    // for the length of a download would be worse than one briefly centred on
    // the frame, so the box stays the frame until there is something to measure.
    const m = measure({ w: 0, h: 0 }, { w: 1919, h: 1052 });
    expect([m.width, m.height]).toEqual(['1919px', '1052px']);
  });
});

describe('Slides screen — the dot rail sits clear of the caption', () => {
  const SLIDES_HTML = renderSlidesPage();

  // Both the rail and a bottom-centre caption are centred on the same x, so
  // nothing separates them horizontally: the only thing that can keep the
  // pips off the words is vertical order. Measured in Chromium at 1919x1052
  // with the event's 3600x2400 photo and its longest caption: at the old
  // 5.5rem the rail landed at y=958 INSIDE the caption box (y=902..1023) and
  // getBoundingClientRect overlap was true; at .5rem it sits at y=1038 with
  // 15px of daylight and overlap is false.
  it('parks the rail below the floor of a bottom caption', () => {
    const rail = /#dots\{[^}]*bottom:([\d.]+)rem/.exec(SLIDES_HTML);
    expect(rail).not.toBeNull();
    const railBottom = Number(rail![1]);
    // .pip is .4rem tall, so the rail's top edge is bottom + .4rem.
    const pip = /\.pip\{[^}]*height:([\d.]+)rem/.exec(SLIDES_HTML);
    expect(pip).not.toBeNull();
    const railTop = railBottom + Number(pip![1]);

    // The caption box bottoms out at the upper end of its clamp — 1rem on any
    // stage taller than 280px, which is every screen this runs on.
    const caption = /\.caption-bottom-center\{bottom:clamp\([\d.]+rem,\d+%,([\d.]+)rem\)/.exec(SLIDES_HTML);
    expect(caption).not.toBeNull();
    expect(railTop).toBeLessThanOrEqual(Number(caption![1]));
  });
});
