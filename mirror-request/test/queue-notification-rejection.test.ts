import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import { QueueService, queueLogger } from '../src/queue/queueService';

// finalizePendingPrint() fires the guest notification with `void`, so a
// rejecting notification service must be caught inside sendNotification() or
// it becomes an unhandledRejection (fatal under Node's default policy).

describe('sendNotification never rejects', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-notify-reject-'));
  const store = new LocalStore(path.join(dir, 'test.sqlite'));
  const service = new QueueService(store, { SESSION_TIMEOUT_MS: 60_000, NEXT_GUEST_COUNTDOWN_MS: 5_000, SESSION_MAX_RETRIES: 2 });

  afterEach(() => {
    service.stop();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('logs a warning instead of leaking an unhandled rejection', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const warn = vi.spyOn(queueLogger, 'warn');
    service.bindIsAgentOnline(() => false);
    service.bindImageUrlResolver(async () => undefined);
    service.bindNotificationService({ sendPhotoLink: () => Promise.reject(new Error('smtp down')) });

    // Mid-grace with a photo already written: recover() finalizes through
    // the grace door, which completes the job and sends the notification.
    store.enqueueJob({ id: 'job-x', queued_at: 1_000 });
    store.updateJobStatus('job-x', 'in_progress', 'acknowledged_at', Date.now());
    store.setBoothBusy('job-x');
    store.openBoothAttempt();
    store.closeBoothAttempt();
    store.openOrOverwritePendingPrint({ jobId: 'job-x', compositePath: 'C:\\x\\Prints\\a.jpg', attemptNo: 1, openedAt: Date.now(), expiresAt: Date.now() + 600_000 });
    store.setPendingPrintPhotoUrl('job-x', 'https://fotoshare.co/i/abc');

    service.recover();
    await new Promise((resolve) => setTimeout(resolve, 20));
    process.off('unhandledRejection', unhandled);

    expect(store.getJob('job-x')!.status).toBe('completed');
    expect(unhandled).not.toHaveBeenCalled();
    expect(warn.mock.calls.map(String).some((l) => l.includes('job-x') && l.includes('smtp down'))).toBe(true);
  });
});
