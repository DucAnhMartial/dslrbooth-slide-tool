import { describe, it, expect, afterEach, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import { createCmsIpGate } from '../src/cms/cmsIpGate';
import { createCmsRouter } from '../src/cms/cmsRouter';
import { hashPassword } from '../src/cms/cmsAuth';
import { cmsNotificationLogger } from '../src/cms/cmsNotificationRoutes';
import { BOOTH_LINK, NOOP_RUNTIME } from './helpers/cmsBoothLink';

// ---------------------------------------------------------------------------
// CMS-08 — an operator re-arms ONE `failed` notification from the CMS.
//
// Every case runs through `supertest` on a REAL `createCmsRouter` with a REAL
// LocalStore in a temp file, never on the route factory called directly: half
// of D-08 is "same authentication", and that half is the mount ORDER inside
// the router, which is only observable through the whole router.
//
// There is deliberately no `http.Server` in this file. The route sends
// nothing — it re-arms the row and the sweeper sends (D-09). A test here that
// needed a receiver in order to go green would mean the route had grown its
// own delivery path.
// ---------------------------------------------------------------------------

const WHITELISTED_IP = '10.0.0.5';
const TEST_PASSWORD = 'operator-pass-17-05';
const CMS_CFG = {
  CMS_USERNAME: 'operator',
  CMS_PASSWORD_HASH: hashPassword(TEST_PASSWORD),
  CMS_SESSION_COOKIE_NAME: 'cms_session',
};
const OFFLINE_AGENT = { isAgentOnline: () => false, sendEvent: () => false };

/**
 * A loopback `.jpg` — never a real share URL. The row is only ever read by the
 * CMS here, but the habit is the point: nothing in this phase's tests carries a
 * bearer URL.
 */
const SEED_PHOTO_URL = 'http://127.0.0.1:9/seed-photo-17-05.jpg';

const J_FAILED = 'job-failed-ok';
const J_NOURL = 'job-failed-nourl';
const J_DELIVERED = 'job-delivered';
const J_RETRYING = 'job-retrying';
const GUEST_NAME = 'Nguyễn Thị Khách Thật';
/** Two months in the past: the production rows are 2026-08, this is the shape. */
const TWO_MONTHS_MS = 61 * 24 * 3_600_000;

const tmpDirs: string[] = [];
const openStores: LocalStore[] = [];
const openDbs: Database.Database[] = [];

interface Harness {
  app: express.Express;
  store: LocalStore;
  file: string;
  /** A second, test-only connection: reads raw rows and back-dates `updatedAt`. */
  raw: Database.Database;
  login: () => Promise<string>;
}

function build(): Harness {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-cms-notif-'));
  tmpDirs.push(dir);
  const file = path.join(dir, 'test.sqlite');
  const store = new LocalStore(file);
  openStores.push(store);
  const raw = new Database(file);
  openDbs.push(raw);

  const app = express();
  app.use((req, _res, next) => {
    Object.defineProperty(req, 'ip', { value: WHITELISTED_IP, configurable: true });
    next();
  });
  app.use(
    '/cms',
    createCmsIpGate([WHITELISTED_IP]),
    express.urlencoded({ extended: false }),
    express.json(),
    createCmsRouter(store, CMS_CFG, OFFLINE_AGENT, BOOTH_LINK, NOOP_RUNTIME),
  );

  const login = async (): Promise<string> => {
    const res = await request(app)
      .post('/cms/login')
      .type('form')
      .send({ username: CMS_CFG.CMS_USERNAME, password: TEST_PASSWORD });
    expect(res.status).toBe(303);
    const setCookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    const pair = setCookie.map((c) => c.split(';')[0]).find((c) => c.startsWith('cms_session='));
    expect(pair, 'login did not set a session cookie').toBeTruthy();
    return pair as string;
  };
  return { app, store, file, raw, login };
}

function registration(store: LocalStore, jobId: string, name: string): void {
  store.ingestRegistration({
    id: jobId,
    name,
    email: `${jobId}@example.invalid`,
    phone: '0900000000',
    mode: 'print',
    registered_at: '2026-08-13 10:00:00.000000',
    received_at: 1_000,
    queued_at: 1_000,
  });
}

/** The four states the surface has to tell apart, all through the real store. */
function seedAll(h: Harness): void {
  const { store, raw } = h;
  registration(store, J_FAILED, GUEST_NAME);
  registration(store, J_NOURL, 'Khách Không Link');
  registration(store, J_DELIVERED, 'Khách Đã Nhận');
  registration(store, J_RETRYING, 'Khách Đang Thử Lại');

  store.saveNotification({ jobId: J_FAILED, status: 'failed', attempts: 3, lastError: 'fetch failed', photoUrl: SEED_PHOTO_URL, dueAt: 1 });
  store.saveNotification({ jobId: J_NOURL, status: 'failed', attempts: 3, lastError: 'fetch failed', dueAt: 1 });
  store.saveNotification({ jobId: J_DELIVERED, status: 'delivered', attempts: 1, photoUrl: SEED_PHOTO_URL, dueAt: 1 });
  store.saveNotification({ jobId: J_RETRYING, status: 'retrying', attempts: 1, lastError: 'timeout', photoUrl: SEED_PHOTO_URL, dueAt: 1 });

  // updatedAt is written by saveNotification as "now". Back-date the failed
  // rows so the photo-age notice has something real to say.
  const old = new Date(Date.now() - TWO_MONTHS_MS).toISOString();
  raw.prepare(`UPDATE notification_record SET updatedAt = ? WHERE jobId IN (?, ?)`).run(old, J_FAILED, J_NOURL);
}

function row(h: Harness, jobId: string): Record<string, unknown> | undefined {
  return h.raw.prepare('SELECT * FROM notification_record WHERE jobId = ?').get(jobId) as
    | Record<string, unknown>
    | undefined;
}

/** The markup the operator reads: no <style>, no <script>. The shared chrome carries `@keyframes`. */
function visible(html: string): string {
  return html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<script[\s\S]*?<\/script>/g, '');
}

afterEach(() => {
  vi.restoreAllMocks();
  while (openDbs.length) {
    try {
      openDbs.pop()?.close();
    } catch {
      /* already closed */
    }
  }
  while (openStores.length) {
    try {
      openStores.pop()?.close();
    } catch {
      /* already closed */
    }
  }
  while (tmpDirs.length) fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

describe('the list page (GET /cms/notifications)', () => {
  it('test 1: lists failed rows with their facts, and never a delivered or retrying row', async () => {
    const h = build();
    seedAll(h);
    const cookie = await h.login();

    const res = await request(h.app).get('/cms/notifications').set('Cookie', cookie).set('Accept', 'text/html');

    expect(res.status).toBe(200);
    expect(res.type).toMatch(/html/);
    expect(res.text).toContain(J_FAILED);
    expect(res.text).toContain(J_NOURL);
    expect(res.text).toContain('fetch failed');
    expect(res.text).not.toContain(J_DELIVERED);
    expect(res.text).not.toContain(J_RETRYING);
  });

  it('test 2: carries no photo URL, no host of one, and no email or phone', async () => {
    const h = build();
    seedAll(h);
    const cookie = await h.login();

    const res = await request(h.app).get('/cms/notifications').set('Cookie', cookie);
    const text = visible(res.text);

    expect(text).not.toContain('fotoshare');
    expect(text).not.toContain('cdn-bz-op');
    expect(text).not.toContain('seed-photo-17-05');
    expect(text).not.toMatch(/https?:\/\//);
    expect(text).not.toContain('@');
    expect(text).not.toContain('0900000000');
  });

  it('test 3: a failed row with no photoUrl is listed, SAID to be unresendable, and has no confirm link', async () => {
    const h = build();
    seedAll(h);
    const cookie = await h.login();

    const res = await request(h.app).get('/cms/notifications').set('Cookie', cookie);

    expect(res.text).toContain(J_NOURL);
    expect(res.text).toContain(`/cms/notifications/resend?job=${J_FAILED}`);
    expect(res.text).not.toContain(`/cms/notifications/resend?job=${J_NOURL}`);
    expect(res.text).toMatch(/Không có ảnh để gửi lại/);
  });

  it('test 3b: with nothing failed it says that is good news rather than rendering an empty table', async () => {
    const h = build();
    const cookie = await h.login();

    const res = await request(h.app).get('/cms/notifications').set('Cookie', cookie);

    expect(res.status).toBe(200);
    expect(res.text).toMatch(/Không có ảnh nào gửi thất bại/);
    expect(res.text).not.toContain('<table');
  });
});

describe('the confirmation page (GET /cms/notifications/resend)', () => {
  it('test 4: names the GUEST, shows the job, the attempts and the reason, and changes nothing', async () => {
    const h = build();
    seedAll(h);
    const cookie = await h.login();
    const before = row(h, J_FAILED);

    const res = await request(h.app).get(`/cms/notifications/resend?job=${J_FAILED}`).set('Cookie', cookie);

    expect(res.status).toBe(200);
    expect(res.text).toContain(GUEST_NAME);
    expect(res.text).toContain(J_FAILED);
    expect(res.text).toContain('fetch failed');
    expect(res.text).toMatch(/sẽ nhận được ảnh/);
    // No photo URL here either.
    expect(visible(res.text)).not.toMatch(/https?:\/\//);
    expect(visible(res.text)).not.toContain('seed-photo-17-05');
    // A GET is not a write.
    expect(row(h, J_FAILED)).toEqual(before);
  });

  it('test 4b: says attempts are RESET TO 0, and says how old the photo is', async () => {
    const h = build();
    seedAll(h);
    const cookie = await h.login();

    const res = await request(h.app).get(`/cms/notifications/resend?job=${J_FAILED}`).set('Cookie', cookie);
    const text = visible(res.text);

    // (i) the reset: without it an operator reads the 0 afterwards as "never tried".
    expect(text).toMatch(/đặt lại về 0/);
    // The CURRENT attempts (3) is shown before the click, so the 0 is a change not a fact.
    expect(text).toMatch(/3\s*lần/);
    // (ii) the age: a number with a time unit beside it, ~2 months here.
    expect(text).toMatch(/\b6[01]\s*ngày/);
  });

  it('test 4c: a fresh failure reads in hours or minutes, not days (the age is computed, not fixed text)', async () => {
    const h = build();
    seedAll(h);
    h.raw
      .prepare('UPDATE notification_record SET updatedAt = ? WHERE jobId = ?')
      .run(new Date(Date.now() - 5 * 60_000).toISOString(), J_FAILED);
    const cookie = await h.login();

    const res = await request(h.app).get(`/cms/notifications/resend?job=${J_FAILED}`).set('Cookie', cookie);
    const text = visible(res.text);

    expect(text).toMatch(/\b5\s*phút/);
    expect(text).not.toMatch(/\d+\s*ngày/);
  });

  it('test 4d: a guest name is escaped — a name is attacker-typed text on a registration form', async () => {
    const h = build();
    seedAll(h);
    h.raw.prepare('UPDATE registration SET name = ? WHERE id = ?').run('<img src=x onerror=alert(1)>', J_FAILED);
    const cookie = await h.login();

    const res = await request(h.app).get(`/cms/notifications/resend?job=${J_FAILED}`).set('Cookie', cookie);

    expect(res.status).toBe(200);
    expect(res.text).not.toContain('<img src=x');
    expect(res.text).toContain('&lt;img src=x');
  });

  it('test 5: an unknown job is 404', async () => {
    const h = build();
    seedAll(h);
    const cookie = await h.login();

    expect((await request(h.app).get('/cms/notifications/resend?job=nope').set('Cookie', cookie)).status).toBe(404);
    expect((await request(h.app).get('/cms/notifications/resend').set('Cookie', cookie)).status).toBe(404);
    // A delivered row is not a "failed row" and has no confirmation page.
    expect((await request(h.app).get(`/cms/notifications/resend?job=${J_DELIVERED}`).set('Cookie', cookie)).status).toBe(404);
  });

  it('test 5b: a failed row with no photoUrl has no confirmation page either (409, not a button that cannot work)', async () => {
    const h = build();
    seedAll(h);
    const cookie = await h.login();

    const res = await request(h.app).get(`/cms/notifications/resend?job=${J_NOURL}`).set('Cookie', cookie);

    expect(res.status).toBe(409);
  });

  it('test 5c: the confirmation form is the shared in-flight shape, and there is no retyped name', async () => {
    const h = build();
    seedAll(h);
    const cookie = await h.login();

    const res = await request(h.app).get(`/cms/notifications/resend?job=${J_FAILED}`).set('Cookie', cookie);

    expect(res.text).toContain('data-mutating');
    expect(res.text).toContain('data-inflight-label');
    expect(res.text).toContain('cmsBusy');
    expect(res.text).toContain('cmsHandleAuth');
    expect(res.text).toContain('/cms/api/notifications/resend');
    expect(res.text).toContain('Hủy');
    expect(res.text).not.toContain('confirmName');
  });
});

describe('the write (POST /cms/api/notifications/resend)', () => {
  it('test 6: re-arms a failed row to retrying / attempts 0 / due now, and says so', async () => {
    const h = build();
    seedAll(h);
    const cookie = await h.login();
    const t0 = Date.now();

    const res = await request(h.app)
      .post('/cms/api/notifications/resend')
      .set('Cookie', cookie)
      .send({ jobId: J_FAILED });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ requeued: true });
    const after = row(h, J_FAILED)!;
    expect(after.status).toBe('retrying');
    expect(after.attempts).toBe(0);
    expect(Number(after.dueAt)).toBeGreaterThanOrEqual(t0);
    // The photo URL survives: the sweeper needs it, and the CMS never touched it.
    expect(after.photoUrl).toBe(SEED_PHOTO_URL);
    expect(after.lastError).toBe('fetch failed');
  });

  it('test 6b: the re-armed row is what the sweeper reads — due, and the only thing it will pick up', async () => {
    const h = build();
    seedAll(h);
    const cookie = await h.login();

    await request(h.app).post('/cms/api/notifications/resend').set('Cookie', cookie).send({ jobId: J_FAILED });

    const due = h.store.getDueNotifications(Date.now() + 1_000, 50).map((n) => n.jobId);
    expect(due).toContain(J_FAILED);
    // The other failed row (no photoUrl) and the delivered row stay out of it.
    expect(due).not.toContain(J_NOURL);
    expect(due).not.toContain(J_DELIVERED);
  });

  it('test 7: a DELIVERED row answers 409 and not one field of it changes', async () => {
    const h = build();
    seedAll(h);
    const cookie = await h.login();
    const before = row(h, J_DELIVERED);

    const res = await request(h.app)
      .post('/cms/api/notifications/resend')
      .set('Cookie', cookie)
      .send({ jobId: J_DELIVERED });

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error');
    expect(row(h, J_DELIVERED)).toEqual(before);
  });

  it('test 7b: a failed row with NO photoUrl answers 409 and does not change; so does a retrying row', async () => {
    const h = build();
    seedAll(h);
    const cookie = await h.login();
    const beforeNoUrl = row(h, J_NOURL);
    const beforeRetrying = row(h, J_RETRYING);

    const a = await request(h.app).post('/cms/api/notifications/resend').set('Cookie', cookie).send({ jobId: J_NOURL });
    const b = await request(h.app).post('/cms/api/notifications/resend').set('Cookie', cookie).send({ jobId: J_RETRYING });

    expect(a.status).toBe(409);
    expect(b.status).toBe(409);
    expect(row(h, J_NOURL)).toEqual(beforeNoUrl);
    expect(row(h, J_RETRYING)).toEqual(beforeRetrying);
    // The two 409s carry DIFFERENT reasons: one has no photo, the other is not failed.
    expect(a.body.error).not.toEqual(b.body.error);
  });

  it('test 7c: a second POST on the same row is a 409 — a double-submitted form re-arms once', async () => {
    const h = build();
    seedAll(h);
    const cookie = await h.login();

    const first = await request(h.app).post('/cms/api/notifications/resend').set('Cookie', cookie).send({ jobId: J_FAILED });
    const afterFirst = row(h, J_FAILED);
    const second = await request(h.app).post('/cms/api/notifications/resend').set('Cookie', cookie).send({ jobId: J_FAILED });

    expect(first.status).toBe(200);
    expect(second.status).toBe(409);
    expect(row(h, J_FAILED)).toEqual(afterFirst);
  });

  it('test 8: a job id that does not exist is 404 — and so is a missing, empty or non-string one', async () => {
    const h = build();
    seedAll(h);
    const cookie = await h.login();

    for (const body of [{ jobId: 'never-existed' }, {}, { jobId: '' }, { jobId: 42 }, { jobId: ['a'] }]) {
      const res = await request(h.app).post('/cms/api/notifications/resend').set('Cookie', cookie).send(body);
      expect(res.status, JSON.stringify(body)).toBe(404);
    }
  });

  it('test 10: exactly one info line per successful POST — job id, the phrase, no guest name; none on a refusal', async () => {
    const h = build();
    seedAll(h);
    const cookie = await h.login();
    const info = vi.spyOn(cmsNotificationLogger, 'info').mockImplementation(() => undefined as never);

    await request(h.app).post('/cms/api/notifications/resend').set('Cookie', cookie).send({ jobId: J_DELIVERED });
    await request(h.app).post('/cms/api/notifications/resend').set('Cookie', cookie).send({ jobId: 'never-existed' });
    expect(info).toHaveBeenCalledTimes(0);

    await request(h.app).post('/cms/api/notifications/resend').set('Cookie', cookie).send({ jobId: J_FAILED });

    expect(info).toHaveBeenCalledTimes(1);
    const line = String(info.mock.calls[0][0]);
    expect(line).toContain(J_FAILED);
    expect(line).toContain('by a confirmed operator action');
    expect(line).not.toContain(GUEST_NAME);
    expect(line).not.toContain('fetch failed');
  });
});

describe('authentication and mount order (D-08)', () => {
  it('test 9 + 12: with no session neither door is reachable, and no field of any row moves', async () => {
    const h = build();
    seedAll(h);
    const before = [J_FAILED, J_NOURL, J_DELIVERED, J_RETRYING].map((id) => row(h, id));

    // A document navigation is redirected to login, carrying where it was going.
    const nav = await request(h.app).get('/cms/notifications').set('Accept', 'text/html');
    expect(nav.status).toBe(302);
    expect(nav.headers.location).toBe(`/cms/login?next=${encodeURIComponent('/cms/notifications')}`);

    const confirmNav = await request(h.app)
      .get(`/cms/notifications/resend?job=${J_FAILED}`)
      .set('Accept', 'text/html');
    expect(confirmNav.status).toBe(302);

    // A JSON fetch is a 401, and a mutating request is NEVER redirected.
    const jsonGet = await request(h.app).get('/cms/notifications');
    expect(jsonGet.status).toBe(401);
    const post = await request(h.app).post('/cms/api/notifications/resend').send({ jobId: J_FAILED });
    expect(post.status).toBe(401);
    expect(post.body).toEqual({ error: 'Unauthorized' });
    const postHtml = await request(h.app)
      .post('/cms/api/notifications/resend')
      .set('Accept', 'text/html')
      .send({ jobId: J_FAILED });
    expect(postHtml.status).toBe(401);

    // None of the four responses carried a name or a job id out.
    for (const res of [nav, confirmNav, jsonGet, post, postHtml]) {
      expect(res.text).not.toContain(GUEST_NAME);
    }
    expect([J_FAILED, J_NOURL, J_DELIVERED, J_RETRYING].map((id) => row(h, id))).toEqual(before);
  });

  it('test 9b: a forged session cookie is no better than none', async () => {
    const h = build();
    seedAll(h);
    const before = row(h, J_FAILED);

    const res = await request(h.app)
      .post('/cms/api/notifications/resend')
      .set('Cookie', 'cms_session=not-a-real-token')
      .send({ jobId: J_FAILED });

    expect(res.status).toBe(401);
    expect(row(h, J_FAILED)).toEqual(before);
  });

  it('test 11: the event list links to the door exactly once', async () => {
    const h = build();
    const cookie = await h.login();

    const res = await request(h.app).get('/cms/').set('Cookie', cookie).set('Accept', 'text/html');

    expect(res.status).toBe(200);
    const links = res.text.match(/href="\/cms\/notifications"/g) ?? [];
    expect(links).toHaveLength(1);
  });
});
