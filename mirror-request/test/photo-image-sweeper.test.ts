import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { LocalStore } from '../src/state/localStore';
import { QueueService } from '../src/queue/queueService';
import { RESOLVE_TIMEOUT_MS } from '../src/display/imageUrlResolver';
import { PHOTO_ROUTE_PREFIX } from '../src/photos/photoAssetStore';
import { createPhotoImageSweeper, photoSweepLogger } from '../src/photos/photoImageSweeper';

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
  // Multi-event: an event is swept because it is open, not through the legacy
  // active_event pointer that nothing sets any more.
  store.openEvent(eventId);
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

describe('multi-event — every event is swept, with no active_event pointer', () => {
  it('fills photos of open events and of a just-closed one (its last session may still be racing)', async () => {
    const { store, dbPath, eventId } = makeStore();
    store.createEvent({ name: 'F' });
    const second = store.listEvents().find((e) => e.id !== eventId)!.id;
    store.openEvent(second);
    store.createEvent({ name: 'G' });
    const closed = store.listEvents().find((e) => e.id !== eventId && e.id !== second)!.id;
    addPhoto(store, eventId, 'A1', INSIDE);
    addPhoto(store, second, 'B1', INSIDE);
    addPhoto(store, closed, 'C1', INSIDE);
    expect(store.getActiveEventId()).toBeUndefined();

    await sweeperFor(store, async (jobId) => store.setEventPhotoImageUrl(jobId, '/photos/x.jpg')).sweep();

    expect(rawImageUrl(dbPath, 'A1')).toBe('/photos/x.jpg');
    expect(rawImageUrl(dbPath, 'B1')).toBe('/photos/x.jpg');
    expect(rawImageUrl(dbPath, 'C1')).toBe('/photos/x.jpg');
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

  it('index.ts resolves swept photos without a booth runtime, so a job of an event with no booth is retried', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.ts'), 'utf8');
    const block = src.slice(src.indexOf('createPhotoImageSweeper({'), src.indexOf('localPrefix:'));
    expect(block).not.toMatch(/runtime\./);
    expect(block).toMatch(/photoResolver\.resolveAndStorePhotoImage\(/);
    expect(src).toMatch(/const photoResolver = createQueueService\(undefined, undefined, store\);/);
  });

  it('start() twice makes one timer, stop() clears it, stop() twice does not throw', () => {
    const { store } = makeStore();
    const setSpy = vi.spyOn(globalThis, 'setInterval');
    const clearSpy = vi.spyOn(globalThis, 'clearInterval');

    const sweeper = sweeperFor(store, async () => {});
    sweeper.start();
    sweeper.start();
    expect(setSpy).toHaveBeenCalledTimes(1);
    // Observed directly rather than inferred from the source: the real timer
    // handle must not keep the process (or this suite) alive.
    expect((setSpy.mock.results[0].value as NodeJS.Timeout).hasRef()).toBe(false);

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
    // The walk-in capture path below files under the store's event (a booth
    // scope in production); on this root store that is the legacy pointer.
    store.setActiveEvent(eventId);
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
    // The walk-in capture path below files under the store's event (a booth
    // scope in production); on this root store that is the legacy pointer.
    store.setActiveEvent(eventId);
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

// ---------------------------------------------------------------------------
// Task 2 — the window edges, the LIMIT, the fail-closed branch, inFlight.
// ---------------------------------------------------------------------------

const WINDOW_FROM = NOW - LOOKBACK;
const WINDOW_TO = NOW - MIN_AGE;

/** A resolver that records the job and takes the row out of the predicate, as the real one does. */
function fillingResolver(store: LocalStore) {
  return vi.fn<ResolveFn>(async (jobId) => {
    store.setEventPhotoImageUrl(jobId, `${PHOTO_ROUTE_PREFIX}${jobId}.jpg`);
  });
}

describe('Test 6 — the lower edge is inclusive, to the millisecond', () => {
  it('sweeps a row captured exactly at windowFrom and never one captured 1 ms earlier', async () => {
    const { store, eventId } = makeStore();
    addPhoto(store, eventId, 'ON_EDGE', WINDOW_FROM);
    addPhoto(store, eventId, 'JUST_OUTSIDE', WINDOW_FROM - 1);

    const resolveAndStore = fillingResolver(store);
    await sweeperFor(store, resolveAndStore).sweep();

    expect(resolveAndStore.mock.calls.map((c) => c[0])).toEqual(['ON_EDGE']);
  });
});

describe('Test 7 — the upper edge is inclusive, to the millisecond', () => {
  it('sweeps a row captured exactly at windowTo and never one captured 1 ms later (the race with the first resolve)', async () => {
    const { store, eventId } = makeStore();
    addPhoto(store, eventId, 'ON_EDGE', WINDOW_TO);
    addPhoto(store, eventId, 'JUST_TOO_NEW', WINDOW_TO + 1);

    const resolveAndStore = fillingResolver(store);
    await sweeperFor(store, resolveAndStore).sweep();

    expect(resolveAndStore.mock.calls.map((c) => c[0])).toEqual(['ON_EDGE']);
  });
});

describe('Test 8 — a three-day-old NULL is never swept, however often the sweep runs', () => {
  it('leaves the old row alone across several cycles while a fresh row proves the sweep did run', async () => {
    const { store, eventId } = makeStore();
    addPhoto(store, eventId, 'OLD', NOW - 3 * 24 * 3600 * 1000);
    addPhoto(store, eventId, 'FRESH', INSIDE);

    const resolveAndStore = vi.fn<ResolveFn>(async () => {}); // never fills: both rows stay candidates
    const sweeper = sweeperFor(store, resolveAndStore);
    await sweeper.sweep();
    await sweeper.sweep();
    await sweeper.sweep();

    const jobs = resolveAndStore.mock.calls.map((c) => c[0]);
    expect(jobs).toEqual(['FRESH', 'FRESH', 'FRESH']);
    expect(jobs).not.toContain('OLD');
  });
});

describe('Test 9 — LIMIT really cuts', () => {
  it('takes exactly `limit` rows in one cycle and the rest in the next', async () => {
    const { store, eventId } = makeStore();
    for (let i = 0; i < 7; i += 1) addPhoto(store, eventId, `J${i}`, INSIDE - i);

    const resolveAndStore = fillingResolver(store);
    const sweeper = sweeperFor(store, resolveAndStore, { limit: 5 });

    await sweeper.sweep();
    expect(resolveAndStore).toHaveBeenCalledTimes(5);
    // newest first: J0..J4 are taken, J5 and J6 wait.
    expect(resolveAndStore.mock.calls.map((c) => c[0])).toEqual(['J0', 'J1', 'J2', 'J3', 'J4']);

    await sweeper.sweep();
    expect(resolveAndStore).toHaveBeenCalledTimes(7);
    expect(resolveAndStore.mock.calls.slice(5).map((c) => c[0])).toEqual(['J5', 'J6']);
  });
});

describe('Test 10 — a limit that means nothing is clamped to 1, never dropped', () => {
  it.each([0, -3, Number.NaN])('limit = %s takes exactly one row per cycle', async (limit) => {
    const { store, eventId } = makeStore();
    for (let i = 0; i < 3; i += 1) addPhoto(store, eventId, `J${i}`, INSIDE - i);

    const resolveAndStore = vi.fn<ResolveFn>(async () => {}); // rows stay candidates
    await sweeperFor(store, resolveAndStore, { limit }).sweep();

    expect(resolveAndStore).toHaveBeenCalledTimes(1);
  });
});

describe('Test 11 — a window that cannot be observed turns the sweep OFF, loudly', () => {
  function silence() {
    return {
      warn: vi.spyOn(photoSweepLogger, 'warn').mockImplementation(() => photoSweepLogger),
      debug: vi.spyOn(photoSweepLogger, 'debug').mockImplementation(() => photoSweepLogger),
    };
  }

  it.each([
    ['an empty window (lookback equals minimum age)', { lookbackMs: MIN_AGE }],
    ['an inverted window (lookback below minimum age)', { lookbackMs: MIN_AGE - 1 }],
  ])('%s: no read, one warning naming both keys', async (_name, over) => {
    const { store, eventId } = makeStore();
    addPhoto(store, eventId, 'J1', INSIDE);
    const read = vi.spyOn(store, 'getEventPhotosNeedingImageUrl');
    const { warn } = silence();
    const resolveAndStore = vi.fn<ResolveFn>(async () => {});

    await sweeperFor(store, resolveAndStore, over).sweep();

    expect(read).not.toHaveBeenCalled();
    expect(resolveAndStore).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    const text = String(warn.mock.calls[0][0]);
    expect(text).toContain('OFF');
    expect(text).toContain('PHOTO_SWEEP_LOOKBACK_MS');
    expect(text).toContain('PHOTO_SWEEP_MIN_AGE_MS');
  });

  it.each([
    ['NaN lookback', { lookbackMs: Number.NaN }],
    ['NaN minimum age', { minAgeMs: Number.NaN }],
    ['NaN clock', { now: () => Number.NaN }],
  ])('%s: no read, one warning (toMs <= fromMs is FALSE for NaN, so this arm must be its own)', async (_name, over) => {
    const { store, eventId } = makeStore();
    addPhoto(store, eventId, 'J1', INSIDE);
    const read = vi.spyOn(store, 'getEventPhotosNeedingImageUrl');
    const { warn } = silence();
    const resolveAndStore = vi.fn<ResolveFn>(async () => {});

    await sweeperFor(store, resolveAndStore, over).sweep();

    expect(read).not.toHaveBeenCalled();
    expect(resolveAndStore).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('OFF');
  });

  it('warns once, not once per cycle, and warns again after the window has been valid in between', async () => {
    const { store } = makeStore();
    const { warn, debug } = silence();
    let clock = Number.NaN;
    const sweeper = sweeperFor(store, async () => {}, { now: () => clock });

    await sweeper.sweep();
    await sweeper.sweep();
    await sweeper.sweep();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(debug).toHaveBeenCalledTimes(2);

    clock = NOW; // the window is valid again: nothing logged, the flag resets
    await sweeper.sweep();
    expect(warn).toHaveBeenCalledTimes(1);

    clock = Number.NaN;
    await sweeper.sweep();
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe('Test 12 — a job already being resolved is not resolved twice', () => {
  it('calls a hung job once across overlapping sweeps, and again once the call has finished', async () => {
    const { store, eventId } = makeStore();
    addPhoto(store, eventId, 'HUNG', INSIDE);

    let release!: () => void;
    const gate = new Promise<void>((res) => {
      release = res;
    });
    const resolveAndStore = vi.fn<ResolveFn>(async () => {
      await gate;
    });
    const sweeper = sweeperFor(store, resolveAndStore);

    const first = sweeper.sweep();
    const second = sweeper.sweep(); // overlaps the first, which is still waiting
    await second;
    expect(resolveAndStore).toHaveBeenCalledTimes(1);

    release();
    await first;

    // The call has finished (the row was not filled, so it is still a candidate):
    // a later cycle may take it again. A job that never leaves the set would be
    // skipped for the rest of the process's life.
    await sweeper.sweep();
    expect(resolveAndStore).toHaveBeenCalledTimes(2);
  });
});

describe('Test 13 — one failing row does not stop the cycle', () => {
  it('calls the rows either side of a throwing one, and releases the re-entrancy flag', async () => {
    const { store, eventId } = makeStore();
    addPhoto(store, eventId, 'A', INSIDE);
    addPhoto(store, eventId, 'B', INSIDE - 1);
    addPhoto(store, eventId, 'C', INSIDE - 2);
    const warn = vi.spyOn(photoSweepLogger, 'warn').mockImplementation(() => photoSweepLogger);
    const read = vi.spyOn(store, 'getEventPhotosNeedingImageUrl');

    const resolveAndStore = vi.fn<ResolveFn>(async (jobId) => {
      if (jobId === 'B') throw new Error(`boom for https://secret.example.invalid/${jobId}`);
    });
    const sweeper = sweeperFor(store, resolveAndStore);

    await expect(sweeper.sweep()).resolves.toBeUndefined();
    expect(resolveAndStore.mock.calls.map((c) => c[0])).toEqual(['A', 'B', 'C']);

    // The log line names the job and never the error text, which can embed a URL.
    expect(warn).toHaveBeenCalledTimes(1);
    const text = String(warn.mock.calls[0][0]);
    expect(text).toContain('B');
    expect(text).not.toContain('secret.example.invalid');

    await sweeper.sweep();
    expect(read).toHaveBeenCalledTimes(2); // a stuck flag would have returned before the second read
  });

  it('a read that throws costs one cycle and does not reject out of sweep()', async () => {
    const { store } = makeStore();
    vi.spyOn(photoSweepLogger, 'warn').mockImplementation(() => photoSweepLogger);
    vi.spyOn(store, 'getEventPhotosNeedingImageUrl').mockImplementation(() => {
      throw new Error('database is closed');
    });
    const sweeper = sweeperFor(store, async () => {});

    await expect(sweeper.sweep()).resolves.toBeUndefined();
    await expect(sweeper.sweep()).resolves.toBeUndefined();
  });
});

describe('Test 14 — the window is exact integer milliseconds', () => {
  it('hands the store now - lookbackMs and now - minAgeMs, compared with ===', async () => {
    const { store, eventId } = makeStore();
    addPhoto(store, eventId, 'J1', INSIDE);
    const read = vi.spyOn(store, 'getEventPhotosNeedingImageUrl');

    await sweeperFor(store, async () => {}).sweep();

    expect(read).toHaveBeenCalledTimes(1);
    const [calledEvent, fromMs, toMs, limit, prefix] = read.mock.calls[0];
    expect(calledEvent).toBe(eventId);
    expect(Number.isInteger(fromMs) && Number.isInteger(toMs)).toBe(true);
    expect(fromMs === NOW - LOOKBACK).toBe(true);
    expect(toMs === NOW - MIN_AGE).toBe(true);
    expect(limit).toBe(5);
    expect(prefix).toBe(PHOTO_ROUTE_PREFIX);
  });
});

// ---------------------------------------------------------------------------
// Task 3 — the lifecycle. Only the interval functions are faked, and `now` is
// still injected, so the window arithmetic above is untouched by a fake clock.
// ---------------------------------------------------------------------------

describe('lifecycle — a stopped sweeper stays stopped', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('start() twice runs one sweep per interval, not two', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { store } = makeStore();
    const read = vi.spyOn(store, 'getEventPhotosNeedingImageUrl');
    const sweeper = sweeperFor(store, async () => {}, { intervalMs: 1_000 });

    sweeper.start();
    sweeper.start();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(read).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(read).toHaveBeenCalledTimes(3);
    sweeper.stop();
  });

  it('after stop() a scheduled cycle no longer runs, and stop() twice does not throw', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { store } = makeStore();
    const read = vi.spyOn(store, 'getEventPhotosNeedingImageUrl');
    const sweeper = sweeperFor(store, async () => {}, { intervalMs: 1_000 });

    sweeper.start();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(read).toHaveBeenCalledTimes(1);

    sweeper.stop();
    expect(() => sweeper.stop()).not.toThrow();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('can be started again after stop()', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { store } = makeStore();
    const read = vi.spyOn(store, 'getEventPhotosNeedingImageUrl');
    const sweeper = sweeperFor(store, async () => {}, { intervalMs: 1_000 });

    sweeper.start();
    sweeper.stop();
    sweeper.start();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(read).toHaveBeenCalledTimes(1);
    sweeper.stop();
  });
});
