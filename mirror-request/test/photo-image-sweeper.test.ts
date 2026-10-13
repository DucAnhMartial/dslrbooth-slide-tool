import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { LocalStore } from '../src/state/localStore';
import { QueueService } from '../src/queue/queueService';
import { RESOLVE_TIMEOUT_MS } from '../src/display/imageUrlResolver';
import { PHOTO_ROUTE_PREFIX } from '../src/photos/photoAssetStore';
import { createPhotoImageSweeper } from '../src/photos/photoImageSweeper';

// ---------------------------------------------------------------------------
// PHO-04 (audit H8): an event_photo whose first image resolution lost a 4 s
// race is refilled by a bounded sweep, not abandoned.
//
// The window arithmetic is pure integer milliseconds, so every case injects
// `now` and NONE uses vi.useFakeTimers() for it: a fake clock would make a
// window test go red or green for a reason that is not the window.
// ---------------------------------------------------------------------------

const SHARE = 'https://fotoshare.co/i/3knbmax';
const CDN = 'https://cdn.example.invalid/x.jpg';
const LOCAL = `${PHOTO_ROUTE_PREFIX}y.jpg`;

const NOW = 1_700_000_000_123; // deliberately odd: a rounding step would show
const MIN_AGE = 10_000;
const LOOKBACK = 7_200_000;
const INSIDE = NOW - 60_000; // well inside [NOW - LOOKBACK, NOW - MIN_AGE]

const tmpDirs: string[] = [];
const openStores: LocalStore[] = [];
const openServices: QueueService[] = [];

function makeStore(): { store: LocalStore; dbPath: string; eventId: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-photo-sweep-'));
  tmpDirs.push(dir);
  const dbPath = path.join(dir, 'test.sqlite');
  const store = new LocalStore(dbPath);
  openStores.push(store);
  store.createEvent({ name: 'E' });
  const eventId = store.listEvents()[0].id;
  store.setActiveEvent(eventId);
  return { store, dbPath, eventId };
}

function addPhoto(
  store: LocalStore,
  eventId: string,
  jobId: string,
  capturedAt: number,
  imageUrl?: string,
): void {
  store.recordEventPhoto({ jobId, eventId, guestName: 'Nguyen Duc Anh', photoUrl: `${SHARE}/${jobId}`, capturedAt });
  if (imageUrl !== undefined) store.setEventPhotoImageUrl(jobId, imageUrl);
}

function rawImageUrl(dbPath: string, jobId: string): string | null {
  const raw = new Database(dbPath, { readonly: true });
  const row = raw.prepare('SELECT image_url FROM event_photo WHERE jobId = ?').get(jobId) as
    | { image_url: string | null }
    | undefined;
  raw.close();
  return row?.image_url ?? null;
}

type ResolveFn = (jobId: string, shareUrl: string, opts?: { timeoutMs?: number }) => Promise<void>;

function sweeperFor(
  store: LocalStore,
  resolveAndStore: ResolveFn,
  over: Partial<Parameters<typeof createPhotoImageSweeper>[0]> = {},
) {
  return createPhotoImageSweeper({
    store,
    resolveAndStore,
    localPrefix: PHOTO_ROUTE_PREFIX,
    intervalMs: 30_000,
    limit: 5,
    minAgeMs: MIN_AGE,
    lookbackMs: LOOKBACK,
    resolveTimeoutMs: 10_000,
    now: () => NOW,
    ...over,
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  while (openServices.length) openServices.pop()?.stop();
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

describe('Test 1 — the vertical slice: a NULL row inside the window is filled in one cycle', () => {
  it('fills the row, calling the resolver once with that job and that photo_url', async () => {
    const { store, dbPath, eventId } = makeStore();
    addPhoto(store, eventId, 'JOB1', INSIDE);
    expect(rawImageUrl(dbPath, 'JOB1')).toBeNull();

    const resolveAndStore = vi.fn<ResolveFn>(async (jobId) => {
      store.setEventPhotoImageUrl(jobId, '/photos/x.jpg');
    });
    await sweeperFor(store, resolveAndStore).sweep();

    expect(rawImageUrl(dbPath, 'JOB1')).toBe('/photos/x.jpg');
    expect(resolveAndStore).toHaveBeenCalledTimes(1);
    expect(resolveAndStore.mock.calls[0][0]).toBe('JOB1');
    expect(resolveAndStore.mock.calls[0][1]).toBe(`${SHARE}/JOB1`);
  });
});

describe('Test 2 — the sweeper is registered in the process lifecycle', () => {
  it('index.ts starts it with the startup block and stops it in shutdown', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.ts'), 'utf8');
    const code = src
      .split('\n')
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
      .join('\n');
    expect(code).toMatch(/photoSweeper\.start\(\)/);
    expect(code).toMatch(/photoSweeper\.stop\(\)/);
    // start() sits next to notifier.start(), stop() next to notifier.stop():
    // the registration is in the same two blocks, not a stray third place.
    expect(code.indexOf('photoSweeper.start()')).toBeGreaterThan(code.indexOf('notifier.start()'));
    expect(code.indexOf('photoSweeper.stop()')).toBeGreaterThan(code.indexOf('notifier.stop()'));
  });

  it('start() twice makes one timer, stop() clears it, stop() twice does not throw', () => {
    const { store } = makeStore();
    const setSpy = vi.spyOn(globalThis, 'setInterval');
    const clearSpy = vi.spyOn(globalThis, 'clearInterval');

    const sweeper = sweeperFor(store, async () => {});
    sweeper.start();
    sweeper.start();
    expect(setSpy).toHaveBeenCalledTimes(1);

    sweeper.stop();
    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(() => sweeper.stop()).not.toThrow();
    // The second stop() has no timer to clear.
    expect(clearSpy).toHaveBeenCalledTimes(1);
  });
});

describe('Test 3 — one shared function, not two copies of resolve -> download -> write', () => {
  it('the capture path and the sweep path both go through QueueService.resolveAndStorePhotoImage', async () => {
    const { store, eventId } = makeStore();
    const qs = new QueueService(store);
    openServices.push(qs);
    qs.bindImageUrlResolver(async () => undefined);
    const shared = vi.spyOn(qs, 'resolveAndStorePhotoImage');

    // The sweep path: a row in the window, the callback wired the way index.ts wires it.
    addPhoto(store, eventId, 'SWEPT', INSIDE);
    await sweeperFor(store, (jobId, url, opts) => qs.resolveAndStorePhotoImage(jobId, url, opts)).sweep();
    expect(shared).toHaveBeenCalledTimes(1);

    // The capture path: an unbound print upload is recorded as a walk-in and resolved
    // through the same method, un-awaited.
    qs.onAgentEvent('file_upload', undefined, { param3: 'print', param2: `${SHARE}/walkin` });
    await vi.waitFor(() => expect(shared.mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(shared).toHaveBeenCalledTimes(2);
  });

  it('the sweeper module never writes image_url itself (source gate)', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'photos', 'photoImageSweeper.ts'), 'utf8');
    const code = src
      .split('\n')
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
      .join('\n');
    expect(code).not.toContain('setEventPhotoImageUrl');
  });
});

describe('Test 4 — the predicate is "NULL or not local", not only NULL', () => {
  it('selects the NULL row and the CDN row, and not the row that already points at the local route', async () => {
    const { store, eventId } = makeStore();
    addPhoto(store, eventId, 'NULLROW', INSIDE);
    addPhoto(store, eventId, 'CDNROW', INSIDE - 1, CDN);
    addPhoto(store, eventId, 'LOCALROW', INSIDE - 2, LOCAL);

    const resolveAndStore = vi.fn<ResolveFn>(async () => {});
    await sweeperFor(store, resolveAndStore).sweep();

    const picked = resolveAndStore.mock.calls.map((c) => c[0]).sort();
    expect(picked).toEqual(['CDNROW', 'NULLROW']);
  });
});

describe('Test 5 — the sweep path waits longer than the capture path', () => {
  it('hands a timeoutMs larger than RESOLVE_TIMEOUT_MS down to the resolver seam', async () => {
    const { store, eventId } = makeStore();
    const qs = new QueueService(store);
    openServices.push(qs);
    const seen: Array<{ timeoutMs?: number } | undefined> = [];
    qs.bindImageUrlResolver(async (_url, opts) => {
      seen.push(opts);
      return undefined;
    });
    addPhoto(store, eventId, 'JOB1', INSIDE);

    await sweeperFor(store, (jobId, url, opts) => qs.resolveAndStorePhotoImage(jobId, url, opts), {
      resolveTimeoutMs: 12_345,
    }).sweep();

    expect(seen).toHaveLength(1);
    expect(seen[0]?.timeoutMs).toBe(12_345);
    expect(seen[0]!.timeoutMs!).toBeGreaterThan(RESOLVE_TIMEOUT_MS);
  });
});
