import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import { QueueService } from '../src/queue/queueService';

/**
 * STO-07 / audit M6b: tick() runs every 250 ms and its first statement,
 * sweepPendingPrints(), used to call expirePendingPrints(), which wraps a
 * SELECT and an UPDATE in one db.transaction. That is a write transaction
 * four times a second for the whole life of the process, including when
 * pending_print has no 'awaiting' row at all.
 *
 * Everything here uses the REAL timer, a REAL LocalStore on a temp file and a
 * REAL QueueService. No fake timers: the criterion says "in a 10-second
 * observation", and a fake timer cannot show that the real process stopped
 * writing.
 *
 * A zero is only worth something if the window was alive. A write transaction
 * that never opens because the timer never fired looks identical to one that
 * never opens because the gate works, so the idle window below asserts the
 * zero, the tick count and the gate-read count together. A window with no
 * ticks in it is a FAILURE, not a pass.
 *
 * Why not measure this from the filesystem: a write transaction that matches
 * zero rows leaves the .sqlite, -wal and -shm files unchanged in size and
 * mtime, so ls/stat cannot see it. This in-process proxy is the decisive
 * measurement; strace on a separate instance is the corroboration (see
 * 14-MEASUREMENTS.md, STO-07).
 */

const CONFIG = {
  SESSION_TIMEOUT_MS: 300_000,
  NEXT_GUEST_COUNTDOWN_MS: 7_000,
  SESSION_MAX_RETRIES: 2,
  BOOTH_RELEASE_TIMEOUT_MS: 120_000,
  RETAKE_GRACE_MS: 20_000,
};

const OBSERVE_MS = 10_000;
/** 4 ticks per second for 10 seconds is 40; 35 leaves room for timer jitter under load. */
const MIN_BEATS = 35;

const COMPOSITE = 'C:\\dslrBooth\\Test_event\\Prints\\20260812_143526_970.jpg';

interface Rig {
  dir: string;
  store: LocalStore;
  qs: QueueService;
}

function buildRig(): Rig {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tick-txn-'));
  const store = new LocalStore(path.join(dir, 'store.db'));
  const qs = new QueueService(store, CONFIG);
  // Offline Agent: even if a job were queued, tick() must not try to dispatch.
  qs.bindIsAgentOnline(() => false);
  return { dir, store, qs };
}

function teardown(rig: Rig): void {
  // Order matters: stop the timer before the store closes under it.
  rig.qs.stop();
  vi.restoreAllMocks();
  rig.store.close();
  fs.rmSync(rig.dir, { recursive: true, force: true });
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe('STO-07: tick() opens no write transaction when nothing is due', () => {
  describe('idle window: empty pending_print, real 250 ms timer, 10 seconds', () => {
    let rig: Rig;
    let expireCalls = 0;
    let beatCalls = 0;
    let gateCalls = 0;
    let elapsedMs = 0;

    beforeAll(async () => {
      rig = buildRig();
      const expireSpy = vi.spyOn(rig.store, 'expirePendingPrints');
      // tick() calls getBoothState() unconditionally after both sweeps, so it
      // counts the beats of the real timer independently of the gate.
      const boothSpy = vi.spyOn(rig.store, 'getBoothState');
      const gateSpy = vi.spyOn(rig.store, 'countExpiredAwaitingPendingPrints');

      const startedAt = Date.now();
      rig.qs.start();
      await sleep(OBSERVE_MS);
      rig.qs.stop();
      elapsedMs = Date.now() - startedAt;

      expireCalls = expireSpy.mock.calls.length;
      beatCalls = boothSpy.mock.calls.length;
      gateCalls = gateSpy.mock.calls.length;
    }, 20_000);

    afterAll(() => {
      teardown(rig);
    });

    it('expirePendingPrints is never called, so no write transaction opens (0 of ~40 ticks)', () => {
      expect(expireCalls, `${expireCalls} expirePendingPrints calls in ${elapsedMs} ms`).toBe(0);
    });

    it('the window was alive: tick() ran at least 35 times in the same 10 seconds', () => {
      // Anti-empty-green. The zero above means nothing if this is also zero.
      expect(beatCalls, `${beatCalls} tick() beats in ${elapsedMs} ms`).toBeGreaterThanOrEqual(MIN_BEATS);
    });

    it('the gate was actually read on each beat: at least 35 reads in the same window', () => {
      // Read 40 times, write 0 times.
      expect(gateCalls, `${gateCalls} gate reads in ${elapsedMs} ms`).toBeGreaterThanOrEqual(MIN_BEATS);
    });
  });

  describe('controls: the sweep still works when there is something to sweep', () => {
    let rig: Rig;

    afterEach(() => {
      teardown(rig);
    });

    it('control: an awaiting row already past expires_at is still swept and marked expired', async () => {
      rig = buildRig();
      rig.store.openOrOverwritePendingPrint({
        jobId: 'job-due',
        compositePath: COMPOSITE,
        attemptNo: 1,
        openedAt: Date.now() - 2_000,
        expiresAt: Date.now() - 1_000,
      });
      const expireSpy = vi.spyOn(rig.store, 'expirePendingPrints');

      rig.qs.start();
      await sleep(1_000);

      expect(expireSpy.mock.calls.length).toBeGreaterThanOrEqual(1);
      expect(rig.store.getPendingPrint('job-due')?.status).toBe('expired');
    }, 10_000);

    it('control: an awaiting row NOT yet due opens no transaction either, and stays awaiting', async () => {
      // Records that the gate uses the same predicate as expirePendingPrints()
      // (status = awaiting AND expires_at <= now), not merely "is there any
      // awaiting row" — a superset of the criterion, said out loud rather than
      // arrived at by accident.
      rig = buildRig();
      rig.store.openOrOverwritePendingPrint({
        jobId: 'job-not-due',
        compositePath: COMPOSITE,
        attemptNo: 1,
        openedAt: Date.now(),
        expiresAt: Date.now() + 600_000,
      });
      const expireSpy = vi.spyOn(rig.store, 'expirePendingPrints');

      rig.qs.start();
      await sleep(1_000);

      expect(expireSpy.mock.calls.length).toBe(0);
      expect(rig.store.getPendingPrint('job-not-due')?.status).toBe('awaiting');
    }, 10_000);
  });

  describe('D-11: the sweep call has not moved', () => {
    it('the first non-comment statement of tick() is this.sweepPendingPrints();', () => {
      const source = fs.readFileSync(path.join(__dirname, '../src/queue/queueService.ts'), 'utf8');
      const start = source.indexOf('private tick(): void {');
      expect(start).toBeGreaterThan(-1);
      const body = source.slice(start, start + 2600).split('\n').slice(1);
      const code = body
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .filter((line) => !line.startsWith('//') && !line.startsWith('*') && !line.startsWith('/*'));
      expect(code[0]).toBe('this.sweepPendingPrints();');
    });
  });
});
