import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { LocalStore } from '../src/state/localStore';
import { QueueService, queueLogger } from '../src/queue/queueService';

// Audit 2026-11-29 §3 "Trộn lẫn dữ liệu" (X1/X2/X3): the Agent keeps its
// activeJobId after a session ends, so an upload can carry the wrong guest's
// jobId. These cases pin the server-side guards against a real LocalStore.

const A = 'ATTRIB-A';
const PRINTS = 'C:\\dslrBooth\\Event\\Prints\\';
const URL_A = 'https://fotoshare.co/i/attribA';
const B = 'ATTRIB-B';
const URL_STRANGER = 'https://fotoshare.co/i/stranger';
const URL_B = 'https://fotoshare.co/i/attribB';

const CONFIG = {
  SESSION_TIMEOUT_MS: 300_000,
  NEXT_GUEST_COUNTDOWN_MS: 5_000,
  SESSION_MAX_RETRIES: 2,
  BOOTH_RELEASE_TIMEOUT_MS: 120_000,
  RETAKE_GRACE_MS: 60_000,
};

describe('photo attribution guards (real LocalStore)', () => {
  let dir: string;
  let store: LocalStore;
  let service: QueueService;
  let sendPhotoLink: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'queue-photo-attribution-'));
    store = new LocalStore(path.join(dir, 'store.db'));
    service = new QueueService(store, CONFIG);
    service.bindIsAgentOnline(() => true);
    service.bindSendCommand(() => {});
    service.bindAnnouncement(() => {});
    sendPhotoLink = vi.fn(async () => {});
    service.bindNotificationService({ sendPhotoLink });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    service.stop();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** Guest shoots, composite exists, grace door closes the job (no upload yet). */
  function shootAndCloseNoPhoto(jobId: string, stem: string): void {
    store.enqueueJob({ id: jobId, queued_at: Date.now() });
    store.setBoothBusy(jobId);
    service.onAgentEvent('session_start', jobId, {});
    service.onAgentEvent('processing_start', jobId, { param1: `${PRINTS}${stem}.jpg` });
    (service as unknown as { finalizePendingPrint(id: string, door: string): boolean })
      .finalizePendingPrint(jobId, 'grace');
    expect(store.getJob(jobId)?.status).toBe('no_photo');
    expect(store.getBoothCurrentJobId()).toBeUndefined();
  }

  describe('X1: walk-up session tagged with a closed no_photo job', () => {
    it('control: the real late upload of A is still delivered to A', () => {
      shootAndCloseNoPhoto(A, '20261129_100000_000');

      service.onAgentEvent('file_upload', A, { param3: 'print', param2: URL_A });

      expect(store.getJob(A)?.status).toBe('completed');
      expect(sendPhotoLink).toHaveBeenCalledWith(A, URL_A);
    });

    it('a walk-up session_start carrying A seals A: the stranger\'s upload never reaches A', () => {
      shootAndCloseNoPhoto(A, '20261129_100000_000');
      const warnSpy = vi.spyOn(queueLogger, 'warn');

      service.onAgentEvent('session_start', A, {});
      service.onAgentEvent('file_upload', A, { param3: 'print', param2: URL_STRANGER });

      expect(store.getJob(A)?.status).toBe('no_photo');
      expect(sendPhotoLink).not.toHaveBeenCalled();
      expect(store.getPendingPrint(A)?.photoUrl).toBeUndefined();
      expect(warnSpy.mock.calls.some((c) => String(c[0]).includes(`Print upload for ${A} refused`))).toBe(true);
    });

    it('the seal does not refuse A\'s own late upload when its Prints stem is A\'s composite', () => {
      shootAndCloseNoPhoto(A, '20261129_100000_000');
      service.onAgentEvent('session_start', A, {});

      service.onAgentEvent('file_upload', A, { param1: `${PRINTS}20261129_100000_000_1x.jpg`, param2: URL_A, param3: 'print' });

      expect(store.getJob(A)?.status).toBe('completed');
      expect(sendPhotoLink).toHaveBeenCalledWith(A, URL_A);
    });
  });

  describe('D7: the finalize gate is atomic outside the event transaction', () => {
    it('a throw mid-finalize through the operator door leaves no partial write', () => {
      store.enqueueJob({ id: A, queued_at: Date.now() });
      store.setBoothBusy(A);
      service.onAgentEvent('session_start', A, {});
      service.onAgentEvent('processing_start', A, { param1: `${PRINTS}20261129_100000_000.jpg` });
      service.onAgentEvent('file_upload', A, { param1: `${PRINTS}20261129_100000_000_1x.jpg`, param2: URL_A, param3: 'print' });
      vi.spyOn(store, 'completeJob').mockImplementation(() => { throw new Error('disk full'); });

      expect(() => service.releaseForOperator(A)).toThrow('disk full');

      expect(store.getPendingPrint(A)?.status).toBe('awaiting');
      expect(store.getPendingPrint(A)?.approvedBy).toBeUndefined();
      expect(store.getJob(A)?.status).toBe('in_progress');
    });
  });

  describe('X2/X3: a print upload whose composite is not the slot\'s', () => {
    const upload = (jobId: string, stem: string, url: string) =>
      service.onAgentEvent('file_upload', jobId, { param1: `${PRINTS}${stem}_1x.jpg`, param2: url, param3: 'print', param4: 'Event' });

    function dispatchBWithSlot(): void {
      store.enqueueJob({ id: B, queued_at: Date.now() });
      store.setBoothBusy(B);
      service.onAgentEvent('session_start', B, {});
      service.onAgentEvent('processing_start', B, { param1: `${PRINTS}20261129_100200_000.jpg` });
    }

    it('X2: A\'s late upload stamped with B\'s jobId goes to A (stem match), not to B and not dropped', () => {
      shootAndCloseNoPhoto(A, '20261129_100000_000');
      dispatchBWithSlot();

      upload(B, '20261129_100000_000', URL_A);
      expect(store.getPendingPrint(B)?.photoUrl).toBeUndefined();
      expect(store.getJob(A)?.status).toBe('completed');
      expect(sendPhotoLink).toHaveBeenCalledWith(A, URL_A);
      expect(sendPhotoLink).not.toHaveBeenCalledWith(B, expect.anything());

      upload(B, '20261129_100200_000', URL_B);
      expect(store.getPendingPrint(B)?.photoUrl).toBe(URL_B);
    });

    it('X2 before B\'s slot opens: A\'s late upload stamped with B still goes to A', () => {
      shootAndCloseNoPhoto(A, '20261129_100000_000');
      store.enqueueJob({ id: B, queued_at: Date.now() });
      store.setBoothBusy(B);
      service.onAgentEvent('session_start', B, {});

      upload(B, '20261129_100000_000', URL_A);
      expect(store.getJob(A)?.status).toBe('completed');
      expect(sendPhotoLink).toHaveBeenCalledWith(A, URL_A);
    });

    it('an upload whose stem matches no slot at all is refused with a warn', () => {
      dispatchBWithSlot();
      const warnSpy = vi.spyOn(queueLogger, 'warn');

      upload(B, '20261129_090000_000', URL_STRANGER);
      expect(store.getPendingPrint(B)?.photoUrl).toBeUndefined();
      expect(sendPhotoLink).not.toHaveBeenCalled();
      expect(warnSpy.mock.calls.some((c) => String(c[0]).includes(`Print upload for ${B} refused`))).toBe(true);
    });

    it('two other slots holding the same stem: refused with a warn, delivered to neither', () => {
      shootAndCloseNoPhoto(A, '20261129_100000_000');
      const C = 'ATTRIB-C';
      store.openOrOverwritePendingPrint({ jobId: C, compositePath: `${PRINTS}20261129_100000_000.jpg`, attemptNo: 1, openedAt: Date.now(), expiresAt: Date.now() + 60_000 });
      dispatchBWithSlot();
      const warnSpy = vi.spyOn(queueLogger, 'warn');

      upload(B, '20261129_100000_000', URL_A);
      expect(sendPhotoLink).not.toHaveBeenCalled();
      expect(store.getPendingPrint(A)?.photoUrl).toBeUndefined();
      expect(store.getPendingPrint(C)?.photoUrl).toBeUndefined();
      expect(warnSpy.mock.calls.some((c) => String(c[0]).includes('matches 2 slots'))).toBe(true);
    });

    it('a slot opened more than an hour ago is not a stem owner', () => {
      const old = Date.now() - 2 * 60 * 60_000;
      store.openOrOverwritePendingPrint({ jobId: A, compositePath: `${PRINTS}20261129_080000_000.jpg`, attemptNo: 1, openedAt: old, expiresAt: old + 60_000 });
      expect(store.findPendingPrintsByComposite('20261129_080000_000')).toEqual([]);
    });

    it('an unknown-stem upload on an idle booth is kept as a walk-in, never sent to a guest', () => {
      store.setActiveEvent(store.createEvent({ name: 'Ev' }).id);
      shootAndCloseNoPhoto(B, '20261129_100200_000');

      upload(B, '20261129_090000_000', URL_STRANGER);
      const photos = store.listEventPhotos(store.getActiveEventId() ?? '', { limit: 50, offset: 0 });
      expect(photos.filter((p) => p.jobId.startsWith('WALKIN-'))).toHaveLength(1);
      expect(sendPhotoLink).not.toHaveBeenCalled();
      expect(store.getJob(B)?.status).toBe('no_photo');
    });

    it('X3: a retake\'s discarded-attempt upload does not land in the new attempt\'s slot', () => {
      store.enqueueJob({ id: A, queued_at: Date.now() });
      store.setBoothBusy(A);
      service.onAgentEvent('session_start', A, {});
      service.onAgentEvent('processing_start', A, { param1: `${PRINTS}20261129_100000_000.jpg` });
      service.onAgentEvent('session_start', A, {});
      service.onAgentEvent('processing_start', A, { param1: `${PRINTS}20261129_100100_000.jpg` });

      upload(A, '20261129_100000_000', URL_STRANGER);
      expect(store.getPendingPrint(A)?.photoUrl).toBeUndefined();

      upload(A, '20261129_100100_000', URL_A);
      expect(store.getPendingPrint(A)?.photoUrl).toBe(URL_A);
    });

    it('control: an upload with no Prints path keeps today\'s behaviour', () => {
      shootAndCloseNoPhoto(A, '20261129_100000_000');
      service.onAgentEvent('file_upload', A, { param3: 'print', param2: URL_A });
      expect(store.getJob(A)?.status).toBe('completed');
    });
  });
});
