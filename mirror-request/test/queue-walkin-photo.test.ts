import { describe, expect, it, vi } from 'vitest';
import { QueueService } from '../src/queue/queueService';
import type { LocalStore } from '../src/state/localStore';

const PHOTO_URL = 'https://fotoshare.co/i/walk-in';

function build(activeEventId: string | null = 'evt-1', boundJobId?: string) {
  const rows = new Map<string, Record<string, unknown>>();
  const recordEventPhoto = vi.fn((photo: { jobId: string } & Record<string, unknown>) => {
    if (rows.has(photo.jobId)) return false;
    rows.set(photo.jobId, photo);
    return true;
  });
  const store = {
    getBoothCurrentJobId: () => boundJobId,
    getActiveEventId: () => activeEventId ?? undefined,
    recordEventPhoto,
    setEventPhotoImageUrl: () => false,
  } as unknown as LocalStore;
  const sendPhotoLink = vi.fn(async () => {});
  const service = new QueueService(store);
  service.bindNotificationService({ sendPhotoLink });
  service.bindImageUrlResolver(async () => undefined);
  return { service, rows, recordEventPhoto, sendPhotoLink };
}

describe('QueueService walk-in photo capture', () => {
  it('records an unbound print upload once under the active event and never notifies', () => {
    const { service, rows, sendPhotoLink } = build();
    const payload = { param2: PHOTO_URL, param3: 'print' };

    service.onAgentEvent('file_upload', undefined, payload);
    service.onAgentEvent('file_upload', undefined, payload);

    expect(rows.size).toBe(1);
    expect([...rows.values()][0]).toMatchObject({
      jobId: expect.stringMatching(/^WALKIN-[0-9a-f]{8}$/),
      eventId: 'evt-1',
      guestName: 'Khách vãng lai',
      photoUrl: PHOTO_URL,
    });
    expect(sendPhotoLink).not.toHaveBeenCalled();
  });

  it('does not treat an upload as a walk-in while a job is bound', () => {
    const { service, recordEventPhoto } = build('evt-1', 'job-1');
    service.onAgentEvent('file_upload', undefined, { param2: PHOTO_URL, param3: 'print' });
    expect(recordEventPhoto).not.toHaveBeenCalled();
  });

  it('writes nothing when no event is active or the upload is not a print', () => {
    const noEvent = build(null);
    noEvent.service.onAgentEvent('file_upload', undefined, { param2: PHOTO_URL, param3: 'print' });
    expect(noEvent.recordEventPhoto).not.toHaveBeenCalled();

    const original = build();
    original.service.onAgentEvent('file_upload', undefined, { param2: PHOTO_URL, param3: 'original' });
    expect(original.recordEventPhoto).not.toHaveBeenCalled();
  });

  it('rescues a stale-id replay as a walk-in when its finalized slot rejects the URL', () => {
    const { service, rows, sendPhotoLink } = build();
    const store = (service as unknown as { store: Record<string, unknown> }).store;
    store.getPendingPrint = () => ({ status: 'resolved', photoUrl: 'https://fotoshare.co/i/old', attemptNo: 1 });
    store.setPendingPrintPhotoUrl = () => false;

    service.onAgentEvent('file_upload', 'stale-job', { param2: PHOTO_URL, param3: 'print' });

    expect(rows.size).toBe(1);
    expect(sendPhotoLink).not.toHaveBeenCalled();
  });
});
