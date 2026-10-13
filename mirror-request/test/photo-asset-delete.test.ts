import { describe, it, expect, afterEach, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import { createCmsIpGate } from '../src/cms/cmsIpGate';
import { createSessionStore, createRequireSession } from '../src/cms/cmsAuth';
import { createCmsPhotoRoutes } from '../src/cms/cmsPhotoRoutes';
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
});
