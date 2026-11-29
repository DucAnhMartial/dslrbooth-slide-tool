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
const URL_STRANGER = 'https://fotoshare.co/i/stranger';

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
  });
});
