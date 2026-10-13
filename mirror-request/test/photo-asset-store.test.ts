import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { LocalStore } from '../src/state/localStore';
import { QueueService } from '../src/queue/queueService';
import {
  createPhotoAssetStore,
  PhotoAssetError,
  PHOTO_ROUTE_PREFIX,
  type PhotoAssetStore,
} from '../src/photos/photoAssetStore';
import { installLoopbackOnlyFetch, type LoopbackOnlyFetch } from './helpers/loopbackOnlyFetch';

// ---------------------------------------------------------------------------
// PHO-03 (audit H7): the fetch-and-store half.
//
// A guest photo's bytes are fetched from an address a THIRD PARTY chose (the
// og:image of a share page) and written to this machine's disk. Every case
// here drives the real `createPhotoAssetStore()` with an injected `fetchImpl`
// that records its calls, because the discriminating number in most of these
// cases is HOW MANY requests left the process — "refused before sending" and
// "sent, then refused" are the whole difference between having an SSRF hole
// and not.
//
// No real network: the stub is the only fetch the module can reach, and
// `installLoopbackOnlyFetch()` is installed around every case as a second
// layer — if the module ever bypassed the injected fetch and went to
// `globalThis.fetch`, the gate would refuse it and `blockedCount` would say so.
// ---------------------------------------------------------------------------

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(4096, 0x41)]);
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(4096, 0x42),
]);

// "equal to an entry OR a subdomain of one" (15-01): one entry covers the share
// page host and the CDN host that serves the image.
const ALLOWED = ['photos.example'];
const CDN = 'https://cdn.photos.example/b/833cf/x/20260813_135523.jpg';

interface Reply {
  status?: number;
  headers?: Record<string, string>;
  body?: Uint8Array | null;
}

/** A fetch stand-in that records every URL it was asked for, in order. */
function stubFetch(reply: (url: string, callIndex: number) => Reply | Promise<Reply>) {
  const calls: string[] = [];
  const inits: Array<RequestInit | undefined> = [];
  const fetchImpl = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : (input as Request).url;
    const index = calls.length;
    calls.push(url);
    inits.push(init);
    const r = await reply(url, index);
    return new Response(r.body === undefined ? null : r.body, { status: r.status ?? 200, headers: r.headers });
  }) as typeof fetch;
  return { fetchImpl, calls, inits };
}

const tmpDirs: string[] = [];
function tmpDir(prefix = 'gsd-photo-store-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

let egress: LoopbackOnlyFetch;
beforeEach(() => {
  egress = installLoopbackOnlyFetch();
});
afterEach(() => {
  // The second layer: nothing in this file may reach globalThis.fetch at all.
  expect(egress.blockedCount, `unexpected egress to ${egress.blockedHosts.join(',')}`).toBe(0);
  expect(egress.allowedCount).toBe(0);
  egress.restore();
  while (tmpDirs.length) fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

function storeFor(dir: string, fetchImpl: typeof fetch, over: Partial<Parameters<typeof createPhotoAssetStore>[0]> = {}) {
  return createPhotoAssetStore({
    dir,
    maxBytes: 1_000_000,
    timeoutMs: 5_000,
    maxRedirects: 3,
    allowedHosts: ALLOWED,
    fetchImpl,
    ...over,
  });
}

describe('Test 1: the vertical slice — a valid image URL becomes bytes on disk', () => {
  it('returns the local route path and writes a file that is byte-identical to the source', async () => {
    const dir = tmpDir();
    const { fetchImpl } = stubFetch(() => ({ headers: { 'content-type': 'image/jpeg' }, body: JPEG }));

    const stored = await storeFor(dir, fetchImpl).fetchAndStore('JOB1234', CDN);

    expect(stored).toBe('/photos/JOB1234.jpg');
    expect(stored.startsWith(PHOTO_ROUTE_PREFIX)).toBe(true);
    const onDisk = path.join(dir, 'JOB1234.jpg');
    expect(fs.existsSync(onDisk)).toBe(true);
    expect(Buffer.compare(fs.readFileSync(onDisk), JPEG)).toBe(0);
  });
});

describe('Test 2: the extension comes from the bytes, not from the URL', () => {
  it('a PNG served from a URL ending .jpg is stored as .png', async () => {
    const dir = tmpDir();
    const { fetchImpl } = stubFetch(() => ({ body: PNG }));

    const stored = await storeFor(dir, fetchImpl).fetchAndStore('JOB1234', 'https://cdn.photos.example/x/lying-name.jpg');

    expect(stored).toBe('/photos/JOB1234.png');
    expect(fs.existsSync(path.join(dir, 'JOB1234.png'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'JOB1234.jpg'))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Test 3 — the insertion point keeps the order "row first, third party after".
// ---------------------------------------------------------------------------

const SHARE = 'https://photos.example/i/3knbmax';
const COMPOSITE = 'C:\\dslrBooth\\Prints\\x_2x.jpg';

const openStores: LocalStore[] = [];
const openServices: QueueService[] = [];

function queueHarness() {
  const dir = tmpDir('gsd-photo-queue-');
  const dbPath = path.join(dir, 'test.sqlite');
  const store = new LocalStore(dbPath);
  openStores.push(store);
  store.upsertRegistration({
    id: 'JOB1', name: 'Nguyen Duc Anh', email: 'a@b.c', phone: '0900000000',
    mode: 'photo', registered_at: new Date().toISOString(),
  });
  store.enqueueJob({ id: 'JOB1', queued_at: Date.now() });
  store.openPendingPrint({
    jobId: 'JOB1', compositePath: COMPOSITE, openedAt: Date.now(), expiresAt: Date.now() + 600_000,
  });
  store.createEvent({ name: 'E' });
  const eventId = store.listEvents()[0].id;
  store.setActiveEvent(eventId);
  const qs = new QueueService(store);
  openServices.push(qs);
  return { store, qs, eventId, dbPath, photoDir: path.join(dir, 'photos') };
}

function approve(store: LocalStore, qs: QueueService): void {
  store.setBoothBusy('JOB1');
  store.openBoothAttempt();
  qs.onAgentEvent('printing', 'JOB1', { param1: COMPOSITE });
}

function rawImageUrl(dbPath: string, jobId = 'JOB1'): string | null {
  const raw = new Database(dbPath, { readonly: true });
  const row = raw.prepare('SELECT image_url FROM event_photo WHERE jobId = ?').get(jobId) as
    | { image_url: string | null }
    | undefined;
  raw.close();
  return row?.image_url ?? null;
}

afterEach(() => {
  while (openServices.length) openServices.pop()?.stop();
  while (openStores.length) {
    try {
      openStores.pop()?.close();
    } catch {
      /* already closed */
    }
  }
});

describe('Test 3: the insertion point keeps the order — row first, download after', () => {
  it('the event_photo row exists while the download is still hanging; once it lands image_url is the local path', async () => {
    const { store, qs, eventId, dbPath, photoDir } = queueHarness();
    let release!: () => void;
    const gate = new Promise<void>((res) => { release = res; });
    const { fetchImpl, calls } = stubFetch(async () => {
      await gate;
      return { body: JPEG };
    });
    qs.bindImageUrlResolver(async () => CDN);
    qs.bindPhotoAssetStore(storeFor(photoDir, fetchImpl));

    qs.onAgentEvent('file_upload', 'JOB1', { param3: 'print', param2: SHARE });
    approve(store, qs);

    // The download has been started (or is about to be) and has NOT finished:
    // the guest's row must already be there, carrying the share URL, with no
    // image address yet.
    expect(store.getMostRecentEventPhoto(eventId)?.photoUrl).toBe(SHARE);
    expect(rawImageUrl(dbPath)).toBeNull();
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(rawImageUrl(dbPath)).toBeNull();

    release();
    await vi.waitFor(() => expect(rawImageUrl(dbPath)).toBe('/photos/JOB1.jpg'));
    expect(fs.existsSync(path.join(photoDir, 'JOB1.jpg'))).toBe(true);
  });
});
