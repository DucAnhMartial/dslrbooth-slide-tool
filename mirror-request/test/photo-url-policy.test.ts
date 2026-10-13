import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { LocalStore } from '../src/state/localStore';
import { QueueService, queueLogger } from '../src/queue/queueService';

// ---------------------------------------------------------------------------
// PHO-05 (audit M9): `photoUrl` came from an unauthenticated local query
// string and was checked only for "not empty" before it was persisted, pushed
// to /display and emailed to a guest. These tests pin the gate that now sits
// at the entrance: a URL that does not parse, or whose host is not in the
// `.env` allow-list, is neither stored nor sent, and the job takes the real
// `no_photo` path (finalizePendingPrint -> closeJobNoPhoto).
//
// A real LocalStore on a mkdtemp directory is used on purpose, so the SQL
// predicate behind setPendingPrintPhotoUrl() actually runs. The hostnames
// below are test fixtures that belong to no real system (`.invalid` is
// reserved by RFC 2606), so the static gate in the same plan can scan
// widely without tripping on this file.
// ---------------------------------------------------------------------------

const JOB = 'PHO05A01';
const OTHER_JOB = 'PHO05B02';
const COMPOSITE = 'C:\\booth\\Prints\\fixture.jpg';

const ALLOWED = 'allowed.example';
const REJECTED_HOST = 'cdn.example.invalid';
// The path deliberately looks like a file name with a long digit run: it is
// the kind of fragment a log line must never carry (D-13).
const REJECTED_PATH = '/p/guest-photo-20261013123456789.jpg';
const REJECTED_URL = `https://${REJECTED_HOST}${REJECTED_PATH}`;
const ALLOWED_URL = `https://${ALLOWED}/i/abc123`;

const BASE_CONFIG = {
  SESSION_TIMEOUT_MS: 300_000,
  NEXT_GUEST_COUNTDOWN_MS: 5_000,
  SESSION_MAX_RETRIES: 2,
  BOOTH_RELEASE_TIMEOUT_MS: 120_000,
  RETAKE_GRACE_MS: 20_000,
};

const tmpDirs: string[] = [];
const openStores: LocalStore[] = [];
const services: QueueService[] = [];

function makeStore(): { store: LocalStore; dbPath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-photo-policy-'));
  tmpDirs.push(dir);
  const dbPath = path.join(dir, 'test.sqlite');
  const store = new LocalStore(dbPath);
  openStores.push(store);
  return { store, dbPath };
}

/** A job bound to the booth with an `awaiting` pending-print slot — what a real session looks like by the time a file_upload arrives. */
function openSlot(store: LocalStore, jobId: string): void {
  const now = Date.now();
  store.enqueueJob({ id: jobId, queued_at: now });
  store.updateJobStatus(jobId, 'in_progress', 'session_started_at', now);
  store.setBoothBusy(jobId);
  store.openOrOverwritePendingPrint({
    jobId,
    compositePath: COMPOSITE,
    attemptNo: 1,
    openedAt: now,
    expiresAt: now + 600_000,
  });
}

function makeService(store: LocalStore, allowedHosts: string[]) {
  const sendPhotoLink = vi.fn(async () => {});
  const service = new QueueService(store, { ...BASE_CONFIG, PHOTO_URL_ALLOWED_HOSTS: allowedHosts });
  service.bindNotificationService({ sendPhotoLink });
  service.bindAnnouncement(() => {});
  services.push(service);
  return { service, sendPhotoLink };
}

function finalizeDirectly(service: QueueService, jobId: string, door: 'printing' | 'grace' | 'operator'): boolean {
  return (service as unknown as { finalizePendingPrint: (jobId: string, door: string) => boolean })
    .finalizePendingPrint(jobId, door);
}

function countNotificationRows(dbPath: string, jobId: string): number {
  const db = new Database(dbPath, { readonly: true });
  try {
    const row = db.prepare('SELECT COUNT(*) AS n FROM notification_record WHERE jobId = ?').get(jobId) as { n: number };
    return row.n;
  } finally {
    db.close();
  }
}

afterEach(() => {
  vi.restoreAllMocks();
  while (services.length) services.pop()?.stop();
  while (openStores.length) {
    try {
      openStores.pop()?.close();
    } catch {
      /* already closed */
    }
  }
  while (tmpDirs.length) fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

describe('PHO-05 vertical slice: a file_upload with a host outside the allow-list', () => {
  it('Test 1: is neither persisted nor sent, and logs exactly one line with the reason and hostname but not the URL', () => {
    const { store } = makeStore();
    openSlot(store, JOB);
    const { service, sendPhotoLink } = makeService(store, [ALLOWED]);
    const warnSpy = vi.spyOn(queueLogger, 'warn');

    service.onAgentEvent('file_upload', JOB, { param2: REJECTED_URL, param3: 'print' });

    expect(store.getPendingPrint(JOB)?.photoUrl).toBeUndefined();
    expect(sendPhotoLink).not.toHaveBeenCalled();

    const lines = warnSpy.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('host_not_allowed'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(REJECTED_HOST);
    expect(lines[0]).not.toContain(REJECTED_URL);
    expect(lines[0]).not.toContain(REJECTED_PATH);
  });

  it('Test 2: takes the real no_photo path when grace expires, and leaves no notification_record row', () => {
    const { store, dbPath } = makeStore();
    openSlot(store, JOB);
    const { service, sendPhotoLink } = makeService(store, [ALLOWED]);

    service.onAgentEvent('file_upload', JOB, { param2: REJECTED_URL, param3: 'print' });
    expect(finalizeDirectly(service, JOB, 'grace')).toBe(true);

    expect(store.getJob(JOB)?.status).toBe('no_photo');
    expect(store.getPendingPrint(JOB)?.status).toBe('resolved');
    expect(store.getPendingPrint(JOB)?.photoUrl).toBeUndefined();
    expect(countNotificationRows(dbPath, JOB)).toBe(0);
    expect(sendPhotoLink).not.toHaveBeenCalled();
  });

  it('Test 3: the happy path is unchanged — a host equal to an allow-list entry is written to the slot and sent only at finalize', () => {
    const { store } = makeStore();
    openSlot(store, JOB);
    const { service, sendPhotoLink } = makeService(store, [ALLOWED]);

    service.onAgentEvent('file_upload', JOB, { param2: ALLOWED_URL, param3: 'print' });

    expect(store.getPendingPrint(JOB)?.photoUrl).toBe(ALLOWED_URL);
    expect(sendPhotoLink).not.toHaveBeenCalled();

    finalizeDirectly(service, JOB, 'grace');
    expect(sendPhotoLink).toHaveBeenCalledWith(JOB, ALLOWED_URL);
    expect(store.getJob(JOB)?.status).toBe('completed');
  });

  it('Test 4: the verdict comes from the injected list, not from a constant in the code', () => {
    const { store } = makeStore();
    openSlot(store, JOB);
    // A second slot for another job on the same store: two services, one URL,
    // two lists, two verdicts.
    const now = Date.now();
    store.enqueueJob({ id: OTHER_JOB, queued_at: now });
    store.openOrOverwritePendingPrint({
      jobId: OTHER_JOB,
      compositePath: COMPOSITE,
      attemptNo: 1,
      openedAt: now,
      expiresAt: now + 600_000,
    });
    const sharedUrl = `https://${REJECTED_HOST}/i/shared`;
    const acceptsIt = makeService(store, [REJECTED_HOST]);
    const rejectsIt = makeService(store, [ALLOWED]);

    acceptsIt.service.onAgentEvent('file_upload', JOB, { param2: sharedUrl, param3: 'print' });
    rejectsIt.service.onAgentEvent('file_upload', OTHER_JOB, { param2: sharedUrl, param3: 'print' });

    expect(store.getPendingPrint(JOB)?.photoUrl).toBe(sharedUrl);
    expect(store.getPendingPrint(OTHER_JOB)?.photoUrl).toBeUndefined();
  });
});
