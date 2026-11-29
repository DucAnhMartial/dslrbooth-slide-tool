import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { LocalStore } from '../src/state/localStore';
import { QueueService, queueLogger } from '../src/queue/queueService';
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
  body?: BodyInit | null;
}

/**
 * A fetch stand-in that records every URL it was asked for, in order.
 *
 * It honours the part of the fetch contract this module's safety rests on:
 * with `redirect: 'follow'` (which is also fetch's DEFAULT when the option is
 * absent) the redirect is followed INSIDE the call and the next host receives a
 * request that the caller never gets to inspect — recorded here as one more
 * entry in `calls`, because that is exactly what it is. With `redirect:
 * 'manual'` the 3xx comes back to the caller untouched. A stub that ignored the
 * option would stay green if someone changed the code to `follow`, and the
 * redirect tests would prove nothing.
 */
function stubFetch(reply: (url: string, callIndex: number) => Reply | Promise<Reply>) {
  const calls: string[] = [];
  const inits: Array<RequestInit | undefined> = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : (input as Request).url;
    const index = calls.length;
    calls.push(url);
    inits.push(init);
    const r = await reply(url, index);
    const status = r.status ?? 200;
    const location = r.headers?.location;
    if (status >= 300 && status < 400 && location && (init?.redirect ?? 'follow') === 'follow') {
      // undici gives up after 20 hops; without a bound a loop here would hang
      // the suite instead of failing an assertion.
      if (calls.length >= 20) throw new TypeError('fetch failed: redirect count exceeded');
      return fetchImpl(new URL(location, url).toString(), init);
    }
    return new Response(r.body === undefined ? null : r.body, { status, headers: r.headers });
  };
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
  store.openOrOverwritePendingPrint({
    attemptNo: 1, jobId: 'JOB1', compositePath: COMPOSITE, openedAt: Date.now(), expiresAt: Date.now() + 600_000,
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

// ===========================================================================
// Task 2 — the six controls, measured one at a time.
//
// Where it matters the assertion is on HOW MANY requests were sent, not merely
// on whether the call threw: a throw after the request left the process is an
// SSRF that was merely noticed.
// ===========================================================================

function filesIn(dir: string): string[] {
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
}

describe('Test 7: a host outside the allow-list is refused BEFORE any request is sent', () => {
  it('rejects with url_rejected and the fetch is never called', async () => {
    const dir = tmpDir();
    const { fetchImpl, calls } = stubFetch(() => ({ body: JPEG }));

    const attempt = storeFor(dir, fetchImpl).fetchAndStore('JOB1', 'https://evil.example/x.jpg');

    await expect(attempt).rejects.toBeInstanceOf(PhotoAssetError);
    await expect(attempt).rejects.toMatchObject({ reason: 'url_rejected' });
    expect(calls).toHaveLength(0);
    expect(filesIn(dir)).toEqual([]);
  });

  it('7b: the literal-address guard still applies when the allow-list is the empty development list', async () => {
    const dir = tmpDir();
    const { fetchImpl, calls } = stubFetch(() => ({ body: JPEG }));

    // Empty list = "any https host" (the development escape hatch), so only
    // isFetchableShareUrl stands between this address and the request.
    const attempt = storeFor(dir, fetchImpl, { allowedHosts: [] }).fetchAndStore('JOB1', 'https://169.254.169.254/latest/x.jpg');

    await expect(attempt).rejects.toMatchObject({ reason: 'url_rejected' });
    expect(calls).toHaveLength(0);
  });
});

describe('Test 8: a redirect to a host outside the allow-list is never followed', () => {
  it('sends exactly ONE request, rejects with url_rejected and writes nothing', async () => {
    const dir = tmpDir();
    const { fetchImpl, calls } = stubFetch((url) =>
      url.startsWith('https://cdn.photos.example/')
        ? { status: 302, headers: { location: 'https://evil.example/steal.jpg' } }
        : { body: JPEG },
    );

    const outcome = await storeFor(dir, fetchImpl).fetchAndStore('JOB1', CDN).then(
      (stored) => ({ stored }),
      (error: unknown) => error,
    );

    // THE number, asserted FIRST so that the failure of this control reads as
    // what it is. A second call here means the request already reached the
    // foreign host before anyone could look at where it was going.
    expect(calls).toHaveLength(1);
    expect(outcome).toBeInstanceOf(PhotoAssetError);
    expect(outcome).toMatchObject({ reason: 'url_rejected' });
    expect(filesIn(dir)).toEqual([]);
  });
});

describe('Test 9: a redirect that stays inside the allow-list still works', () => {
  it('follows it by hand: two requests, both with redirect: manual, and the file lands', async () => {
    const dir = tmpDir();
    const { fetchImpl, calls, inits } = stubFetch((_url, i) =>
      i === 0 ? { status: 302, headers: { location: '/b/final.jpg' } } : { body: JPEG },
    );

    const stored = await storeFor(dir, fetchImpl).fetchAndStore('JOB1', CDN);

    expect(stored).toBe('/photos/JOB1.jpg');
    expect(calls).toEqual([CDN, 'https://cdn.photos.example/b/final.jpg']);
    expect(inits.every((init) => init?.redirect === 'manual')).toBe(true);
    expect(Buffer.compare(fs.readFileSync(path.join(dir, 'JOB1.jpg')), JPEG)).toBe(0);
  });
});

describe('Test 10: a redirect loop stops at the configured number of hops', () => {
  it('throws too_many_redirects after exactly maxRedirects + 1 requests and leaves nothing on disk', async () => {
    const dir = tmpDir();
    const { fetchImpl, calls } = stubFetch((_url, i) => ({
      status: 302,
      headers: { location: `https://cdn.photos.example/hop${i + 1}.jpg` },
    }));

    const outcome = await storeFor(dir, fetchImpl, { maxRedirects: 3 }).fetchAndStore('JOB1', CDN).then(
      (stored) => ({ stored }),
      (error: unknown) => error,
    );

    // The count first: it is what separates "stopped at the configured bound"
    // from "something else stopped it eventually".
    expect(calls).toHaveLength(4);
    expect(outcome).toMatchObject({ reason: 'too_many_redirects' });
    expect(filesIn(dir)).toEqual([]);
  });
});

describe('Test 11: the size ceiling is measured on the stream and the stream is cancelled', () => {
  it('throws too_large long before the whole body has been pulled, cancels the source and leaves no file', async () => {
    const dir = tmpDir();
    const CHUNK = 4096;
    const TOTAL_CHUNKS = 200; // 800 KiB offered, against a 10 000 byte ceiling
    const source = { pulled: 0, cancelled: false };
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (source.pulled >= TOTAL_CHUNKS) {
          controller.close();
          return;
        }
        const chunk = new Uint8Array(CHUNK).fill(0x41);
        if (source.pulled === 0) chunk.set([0xff, 0xd8, 0xff, 0xe0]);
        source.pulled += 1;
        controller.enqueue(chunk);
      },
      cancel() {
        source.cancelled = true;
      },
    });
    const { fetchImpl } = stubFetch(() => ({ body }));

    const attempt = storeFor(dir, fetchImpl, { maxBytes: 10_000 }).fetchAndStore('JOB1', CDN);

    await expect(attempt).rejects.toMatchObject({ reason: 'too_large' });
    expect(source.cancelled).toBe(true);
    // The ceiling bit after about three chunks; allow the stream's own
    // read-ahead, but nowhere near the 200 that were on offer.
    expect(source.pulled).toBeLessThan(10);
    expect(filesIn(dir)).toEqual([]);
  });

  it('11b: a body at exactly the ceiling is accepted — it is a cap, not an off-by-one refusal', async () => {
    const dir = tmpDir();
    const exact = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(997, 0x41)]);
    const { fetchImpl } = stubFetch(() => ({ body: exact }));

    const stored = await storeFor(dir, fetchImpl, { maxBytes: 1000 }).fetchAndStore('JOB1', CDN);

    expect(stored).toBe('/photos/JOB1.jpg');
  });
});

describe('Test 12: bytes that are not one of the four image types are never written', () => {
  it.each([
    ['an SVG carrying a script', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')],
    ['an HTML document', Buffer.from('<!doctype html><html><body>not a photo</body></html>')],
  ])('%s -> not_an_image, nothing on disk', async (_label, payload) => {
    const dir = tmpDir();
    const { fetchImpl } = stubFetch(() => ({ headers: { 'content-type': 'image/jpeg' }, body: payload }));

    // The server CLAIMS image/jpeg; the bytes decide.
    const attempt = storeFor(dir, fetchImpl).fetchAndStore('JOB1', CDN);

    await expect(attempt).rejects.toMatchObject({ reason: 'not_an_image' });
    expect(filesIn(dir)).toEqual([]);
  });
});

describe('Test 13: a job id is a checked value before it is part of a file name', () => {
  it.each([
    ['a traversal', '../../etc/passwd'],
    ['65 characters', 'a'.repeat(65)],
    ['empty', ''],
    ['a space', 'a b'],
    ['a dot', 'a.b'],
  ])('%s -> bad_job_id, no request, no directory', async (_label, jobId) => {
    const dir = path.join(tmpDir(), 'never-created');
    const { fetchImpl, calls } = stubFetch(() => ({ body: JPEG }));

    const attempt = storeFor(dir, fetchImpl).fetchAndStore(jobId, CDN);

    await expect(attempt).rejects.toMatchObject({ reason: 'bad_job_id' });
    expect(calls).toHaveLength(0);
    expect(fs.existsSync(dir)).toBe(false);
  });

  it('a walk-in id (WALKIN-<hex>) and a 64-character id are accepted', async () => {
    const dir = tmpDir();
    const { fetchImpl } = stubFetch(() => ({ body: JPEG }));
    const store = storeFor(dir, fetchImpl);

    await expect(store.fetchAndStore('WALKIN-1a2b3c4d', CDN)).resolves.toBe('/photos/WALKIN-1a2b3c4d.jpg');
    await expect(store.fetchAndStore('a'.repeat(64), CDN)).resolves.toBe(`/photos/${'a'.repeat(64)}.jpg`);
  });
});

describe('Test 13b: a non-2xx answer, a network error and a deadline are each their own reason', () => {
  it('a 404 -> http_status, a rejection from fetch -> fetch_failed, and nothing is written', async () => {
    const dir = tmpDir();
    const notFound = stubFetch(() => ({ status: 404, body: 'gone' }));
    await expect(storeFor(dir, notFound.fetchImpl).fetchAndStore('JOB1', CDN)).rejects.toMatchObject({ reason: 'http_status' });

    const broken = (async () => {
      throw new TypeError('fetch failed: https://cdn.photos.example/secret/path');
    }) as typeof fetch;
    const failure = storeFor(dir, broken).fetchAndStore('JOB1', CDN);
    await expect(failure).rejects.toMatchObject({ reason: 'fetch_failed' });
    // The raw network error carries the URL; the error that leaves this module
    // must not.
    await expect(failure).rejects.toSatisfy((e: Error) => !e.message.includes('secret'));
    expect(filesIn(dir)).toEqual([]);
  });

  it('a source that never answers is cut off by the deadline (fetch_failed) and the signal was passed', async () => {
    const dir = tmpDir();
    let seen: AbortSignal | undefined;
    const hanging = ((_input: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        seen = init?.signal ?? undefined;
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
      })) as unknown as typeof fetch;

    const attempt = storeFor(dir, hanging, { timeoutMs: 40 }).fetchAndStore('JOB1', CDN);

    await expect(attempt).rejects.toMatchObject({ reason: 'fetch_failed' });
    expect(seen).toBeInstanceOf(AbortSignal);
    expect(seen!.aborted).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// "History fails alone" — proven with two real failures, not with a comment.
// ---------------------------------------------------------------------------

function collectWarnings(): { lines: () => string[]; restore: () => void } {
  const spy = vi.spyOn(queueLogger, 'warn');
  return {
    lines: () => spy.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('not stored locally')),
    restore: () => spy.mockRestore(),
  };
}

async function runUploadWith(h: ReturnType<typeof queueHarness>, photoStore: PhotoAssetStore) {
  const sendPhotoLink = vi.fn(async () => {});
  h.qs.bindNotificationService({ sendPhotoLink });
  h.qs.bindImageUrlResolver(async () => CDN);
  h.qs.bindPhotoAssetStore(photoStore);
  h.qs.onAgentEvent('file_upload', 'JOB1', { param3: 'print', param2: SHARE });
  approve(h.store, h.qs);
  await vi.waitFor(() => expect(sendPhotoLink).toHaveBeenCalledTimes(1));
  return { sendPhotoLink };
}

describe('Test 14: history fails alone — a failed download costs the guest nothing', () => {
  it('the row stays, image_url keeps the CDN address, the guest is still sent, and one URL-free warning is written', async () => {
    const h = queueHarness();
    const warnings = collectWarnings();
    try {
      const { sendPhotoLink } = await runUploadWith(h, {
        fetchAndStore: async () => {
          throw new Error('boom: https://cdn.photos.example/b/secret-path/x.jpg');
        },
      });

      await vi.waitFor(() => expect(rawImageUrl(h.dbPath)).toBe(CDN));
      expect(h.store.getMostRecentEventPhoto(h.eventId)?.photoUrl).toBe(CDN);
      expect(sendPhotoLink).toHaveBeenCalledWith('JOB1', SHARE);

      expect(warnings.lines()).toHaveLength(1);
      const line = warnings.lines()[0];
      expect(line).toContain('JOB1');
      expect(line).toContain('reason=unexpected');
      expect(line).not.toContain('secret-path');
      expect(line).not.toContain('cdn.photos.example');
      expect(line).not.toContain('https://');
    } finally {
      warnings.restore();
    }
  });
});

describe('Test 15: history fails alone — a disk that cannot be written costs the guest nothing either', () => {
  it('the store directory is a regular file: write_failed, CDN address kept, guest still sent', async () => {
    const h = queueHarness();
    const notADirectory = path.join(tmpDir('gsd-photo-badstore-'), 'photos');
    fs.writeFileSync(notADirectory, 'a regular file where the directory should be');
    const { fetchImpl } = stubFetch(() => ({ body: JPEG }));
    const warnings = collectWarnings();
    try {
      const { sendPhotoLink } = await runUploadWith(h, storeFor(notADirectory, fetchImpl));

      await vi.waitFor(() => expect(rawImageUrl(h.dbPath)).toBe(CDN));
      expect(sendPhotoLink).toHaveBeenCalledWith('JOB1', SHARE);
      expect(warnings.lines()).toHaveLength(1);
      expect(warnings.lines()[0]).toContain('reason=write_failed');
    } finally {
      warnings.restore();
    }
  });
});

describe('Test 16: no failure leaves litter on disk', () => {
  it('a write that fails AFTER the temp file exists removes it (the rename target is a directory)', async () => {
    const dir = tmpDir();
    fs.mkdirSync(path.join(dir, 'JOB1.jpg')); // the real name is taken by a directory
    const { fetchImpl } = stubFetch(() => ({ body: JPEG }));

    const attempt = storeFor(dir, fetchImpl).fetchAndStore('JOB1', CDN);

    await expect(attempt).rejects.toMatchObject({ reason: 'write_failed' });
    expect(filesIn(dir).filter((n) => n.endsWith('.part'))).toEqual([]);
    expect(filesIn(dir)).toEqual(['JOB1.jpg']);
  });

  it('after a redirect loop, an oversize body and a non-image, the directory holds no .part and no file', async () => {
    const dir = tmpDir();
    const loop = stubFetch((_u, i) => ({ status: 302, headers: { location: `https://cdn.photos.example/h${i}.jpg` } }));
    const big = stubFetch(() => ({ body: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(50_000)]) }));
    const text = stubFetch(() => ({ body: Buffer.from('<!doctype html>') }));

    await expect(storeFor(dir, loop.fetchImpl, { maxRedirects: 2 }).fetchAndStore('A1', CDN)).rejects.toBeInstanceOf(PhotoAssetError);
    await expect(storeFor(dir, big.fetchImpl, { maxBytes: 1000 }).fetchAndStore('A2', CDN)).rejects.toBeInstanceOf(PhotoAssetError);
    await expect(storeFor(dir, text.fetchImpl).fetchAndStore('A3', CDN)).rejects.toBeInstanceOf(PhotoAssetError);

    expect(filesIn(dir)).toEqual([]);
  });
});
