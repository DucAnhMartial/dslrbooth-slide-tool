import { describe, it, expect, afterEach, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import { createCmsIpGate } from '../src/cms/cmsIpGate';
import { createSessionStore, createRequireSession } from '../src/cms/cmsAuth';
import { createCmsPhotoRoutes, cmsPhotoLogger } from '../src/cms/cmsPhotoRoutes';
import { serveUploadedAsset } from '../src/cms/uploadHandler';
import { createPhotoAssetStore, PHOTO_ROUTE_PREFIX, type PhotoAssetStore } from '../src/photos/photoAssetStore';

// ---------------------------------------------------------------------------
// PHO-03 (audit H7) — the delete half of the photo lifecycle.
//
// 15-02 put the bytes of every guest's photograph on this machine's disk, and
// `GET /photos/:filename` serves them by FILE NAME, not by database row. So a
// row that is deleted while its file stays is not "deleted": the photograph of
// a real person is still reachable at a URL anyone can guess from the job id —
// and the operator has just retyped the event's name to confirm a sentence that
// promises the history will be gone.
//
// Each case below pins one way that promise can be broken. The fourth assertion
// of the vertical slice (the GET answers 404) is the one that matters: the
// first three can all be green while the route still serves a file under some
// other name.
// ---------------------------------------------------------------------------

const WHITELISTED_IP = '10.0.0.5';

// A JPEG signature plus filler. Only the first three bytes matter to the
// sniffer that guards the serving route; the rest is worth comparing.
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2048, 0x5a)]);

const tmpDirs: string[] = [];
const openStores: LocalStore[] = [];

function makeTmpDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

function makeStore(): LocalStore {
  const store = new LocalStore(path.join(makeTmpDir('gsd-photo-del-db-'), 'test.sqlite'));
  openStores.push(store);
  return store;
}

function makeAssets(dir: string): PhotoAssetStore {
  return createPhotoAssetStore({
    dir,
    maxBytes: 5_242_880,
    timeoutMs: 15_000,
    maxRedirects: 3,
    allowedHosts: [],
  });
}

/** The CMS photo routes AND the serving route, so a deletion can be checked from the outside. */
function build(store: LocalStore, photoDir: string, photoAssets: PhotoAssetStore) {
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
    createCmsPhotoRoutes(store, { photoAssets }),
  );
  app.get('/photos/:filename', serveUploadedAsset(photoDir));
  return { app, cookie: `cms_session=${token}` };
}

/** One captured photo: the row AND the bytes, pointing at each other like 15-02 leaves them. */
function seedPhoto(store: LocalStore, photoDir: string, eventId: string, jobId: string): string {
  fs.mkdirSync(photoDir, { recursive: true });
  const name = `${jobId}.jpg`;
  fs.writeFileSync(path.join(photoDir, name), JPEG);
  store.recordEventPhoto({
    jobId,
    eventId,
    guestName: 'Khách thử',
    photoUrl: `https://fotoshare.co/i/${jobId}`,
    capturedAt: 1_760_000_000_000,
  });
  store.setEventPhotoImageUrl(jobId, `${PHOTO_ROUTE_PREFIX}${name}`);
  return name;
}

afterEach(() => {
  vi.restoreAllMocks();
  while (openStores.length) {
    try {
      openStores.pop()?.close();
    } catch {
      /* already closed */
    }
  }
  while (tmpDirs.length) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

describe('deleting one photo removes its bytes (PHO-03 / H7)', () => {
  it('Test 1: the row, the file and the URL are all gone — the URL answers 404', async () => {
    const photoDir = makeTmpDir('gsd-photo-del-files-');
    const store = makeStore();
    const event = store.createEvent({ name: 'Đám cưới A' });
    const name = seedPhoto(store, photoDir, event.id, 'job-del-1');
    const { app, cookie } = build(store, photoDir, makeAssets(photoDir));

    // Precondition, so the 404 below cannot be a vacuous one: the route DOES
    // serve this file while the row and the bytes exist.
    const before = await request(app).get(`${PHOTO_ROUTE_PREFIX}${name}`);
    expect(before.status).toBe(200);

    const res = await request(app).post('/cms/api/photos/delete').set('Cookie', cookie).send({ jobId: 'job-del-1' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ deleted: true });
    expect(store.getEventPhoto('job-del-1')).toBeUndefined();
    expect(fs.existsSync(path.join(photoDir, name))).toBe(false);
    const after = await request(app).get(`${PHOTO_ROUTE_PREFIX}${name}`);
    expect(after.status).toBe(404);
  });

  it('Test 2: deleteFor removes every extension and any half-written .part of the job, and counts them', () => {
    const photoDir = makeTmpDir('gsd-photo-del-files-');
    const assets = makeAssets(photoDir);
    fs.writeFileSync(path.join(photoDir, 'job-ext.jpg'), JPEG);
    fs.writeFileSync(path.join(photoDir, 'job-ext.png'), JPEG);
    fs.writeFileSync(path.join(photoDir, 'job-ext.jpg.0b9a5f2e-0000-4000-8000-000000000000.part'), JPEG);

    expect(assets.deleteFor('job-ext')).toBe(3);
    expect(fs.readdirSync(photoDir)).toEqual([]);
  });

  it('Test 2b: all four allowed extensions are covered, not just the two the sniffer usually yields', () => {
    const photoDir = makeTmpDir('gsd-photo-del-files-');
    const assets = makeAssets(photoDir);
    for (const ext of ['jpg', 'png', 'gif', 'webp']) fs.writeFileSync(path.join(photoDir, `job-all.${ext}`), JPEG);

    expect(assets.deleteFor('job-all')).toBe(4);
    expect(fs.readdirSync(photoDir)).toEqual([]);
  });

  it('Test 3: deleteFor never touches another job — not even one whose id merely starts the same', () => {
    const photoDir = makeTmpDir('gsd-photo-del-files-');
    const assets = makeAssets(photoDir);
    fs.writeFileSync(path.join(photoDir, 'job-1.jpg'), JPEG);
    fs.writeFileSync(path.join(photoDir, 'job-10.jpg'), JPEG);
    fs.writeFileSync(path.join(photoDir, 'job-1-b.jpg'), JPEG);
    fs.writeFileSync(path.join(photoDir, 'job-10.jpg.0b9a5f2e-0000-4000-8000-000000000000.part'), JPEG);

    expect(assets.deleteFor('job-1')).toBe(1);
    expect(fs.readdirSync(photoDir).sort()).toEqual([
      'job-1-b.jpg',
      'job-10.jpg',
      'job-10.jpg.0b9a5f2e-0000-4000-8000-000000000000.part',
    ]);
  });

  it('Test 4: a job id that is not a job id never becomes a path — nothing is removed and nothing throws', () => {
    const outer = makeTmpDir('gsd-photo-del-outer-');
    const photoDir = path.join(outer, 'photos');
    fs.mkdirSync(photoDir);
    const decoy = path.join(outer, 'decoy.jpg');
    fs.writeFileSync(decoy, JPEG);
    fs.writeFileSync(path.join(photoDir, 'real.jpg'), JPEG);
    const assets = makeAssets(photoDir);

    for (const bad of ['../decoy', '../../etc/passwd', '', '..', '.', 'a/b', 'a.b', 'x'.repeat(65)]) {
      expect(() => assets.deleteFor(bad)).not.toThrow();
      expect(assets.deleteFor(bad)).toBe(0);
    }
    expect(fs.existsSync(decoy)).toBe(true);
    expect(fs.readdirSync(photoDir)).toEqual(['real.jpg']);
  });

  it('Test 4b: a photo directory that was never created is "nothing to remove", not an error', () => {
    const outer = makeTmpDir('gsd-photo-del-outer-');
    const assets = makeAssets(path.join(outer, 'never-created'));

    expect(assets.deleteFor('job-none')).toBe(0);
  });

  it('Test 5: a file that will not go does not turn a finished deletion into a 500, and is logged', async () => {
    const photoDir = makeTmpDir('gsd-photo-del-files-');
    const store = makeStore();
    const event = store.createEvent({ name: 'Đám cưới A' });
    const name = seedPhoto(store, photoDir, event.id, 'job-stuck');
    const failing: PhotoAssetStore = {
      ...makeAssets(photoDir),
      deleteFor: () => {
        throw new Error('EACCES: permission denied');
      },
    };
    const { app, cookie } = build(store, photoDir, failing);
    const info = vi.spyOn(cmsPhotoLogger, 'info').mockImplementation(() => undefined as never);
    const warn = vi.spyOn(cmsPhotoLogger, 'warn').mockImplementation(() => undefined as never);

    const res = await request(app).post('/cms/api/photos/delete').set('Cookie', cookie).send({ jobId: 'job-stuck' });

    // The row IS gone, so the answer is the database's answer.
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ deleted: true });
    expect(store.getEventPhoto('job-stuck')).toBeUndefined();
    // The file survived the stub, and the log says so.
    expect(fs.existsSync(path.join(photoDir, name))).toBe(true);
    expect(info).toHaveBeenCalledTimes(1);
    expect(String(info.mock.calls[0][0])).toContain('not removed: 1');
    expect(warn).toHaveBeenCalledTimes(1);
    const warned = String(warn.mock.calls[0][0]);
    expect(warned).toContain('job-stuck');
    // Neither line carries the guest, the URL or the OS error text.
    for (const line of [String(info.mock.calls[0][0]), warned]) {
      expect(line).not.toContain('Khách thử');
      expect(line).not.toContain('fotoshare');
      expect(line).not.toContain('EACCES');
    }
  });

  it('Test 5b: a row that was already gone leaves the file alone — no row, no authority to delete bytes', async () => {
    const photoDir = makeTmpDir('gsd-photo-del-files-');
    const store = makeStore();
    const event = store.createEvent({ name: 'Đám cưới A' });
    const name = seedPhoto(store, photoDir, event.id, 'job-gone');
    const assets = makeAssets(photoDir);
    const spy = vi.spyOn(assets, 'deleteFor');
    const { app, cookie } = build(store, photoDir, assets);
    // The row disappears out from under the route between its lookup and its delete.
    vi.spyOn(store, 'deleteEventPhoto').mockReturnValue(false);

    const res = await request(app).post('/cms/api/photos/delete').set('Cookie', cookie).send({ jobId: 'job-gone' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ deleted: false });
    expect(spy).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(photoDir, name))).toBe(true);
  });
});

describe('listEventPhotoJobIds (PHO-03 / H7)', () => {
  it('Test 6: returns exactly the ids of the named event', () => {
    const store = makeStore();
    const a = store.createEvent({ name: 'Đám cưới A' });
    const b = store.createEvent({ name: 'Đám cưới B' });
    for (const id of ['a-1', 'a-2', 'a-3']) {
      store.recordEventPhoto({ jobId: id, eventId: a.id, guestName: 'x', photoUrl: `https://fotoshare.co/i/${id}`, capturedAt: 1 });
    }
    for (const id of ['b-1', 'b-2']) {
      store.recordEventPhoto({ jobId: id, eventId: b.id, guestName: 'x', photoUrl: `https://fotoshare.co/i/${id}`, capturedAt: 1 });
    }

    expect(store.listEventPhotoJobIds(a.id).sort()).toEqual(['a-1', 'a-2', 'a-3']);
    expect(store.listEventPhotoJobIds(b.id).sort()).toEqual(['b-1', 'b-2']);
    expect(store.listEventPhotoJobIds('no-such-event')).toEqual([]);
  });
});
