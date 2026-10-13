import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { LocalStore } from '../src/state/localStore';
import { QueueService, queueLogger } from '../src/queue/queueService';
import { isPhotoHostAllowed, parseAllowedPhotoUrl } from '../src/photos/photoUrlPolicy';
import { loadConfig } from '../src/config';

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

describe('PHO-05 host matching: "equal to an entry or a subdomain of one"', () => {
  it('Test 5: adjacency, both directions — a CDN subdomain is accepted, a look-alike registered by someone else is not', () => {
    const list = ['example.com'];
    // The real CDN host differs from the page host, so one entry must cover both.
    expect(isPhotoHostAllowed('cdn-bz-op.example.com', list)).toBe(true);
    expect(isPhotoHostAllowed('example.com', list)).toBe(true);
    // Case and a trailing dot (FQDN form) do not change the verdict.
    expect(isPhotoHostAllowed('EXAMPLE.COM', list)).toBe(true);
    expect(isPhotoHostAllowed('example.com.', list)).toBe(true);
    // A bare suffix match would accept this one: a domain anyone can register.
    expect(isPhotoHostAllowed('evilexample.com', list)).toBe(false);
    // The entry appearing inside a longer, unrelated domain is not a match either.
    expect(isPhotoHostAllowed('example.com.attacker.test', list)).toBe(false);
    // The same verdicts through the full parser, which is what the queue calls.
    expect(parseAllowedPhotoUrl('https://cdn-bz-op.example.com/b/x.jpg', list).ok).toBe(true);
    expect(parseAllowedPhotoUrl('https://EXAMPLE.COM./x.jpg', list).ok).toBe(true);
    const evil = parseAllowedPhotoUrl('https://evilexample.com/x.jpg', list);
    expect(evil).toEqual({ ok: false, reason: 'host_not_allowed', hostname: 'evilexample.com' });
  });

  it('Test 6: a bare endsWith is wrong, and this case exists to fail the day someone "simplifies" the rule back to it', () => {
    // The attack, stated as a fact about the language before any claim about our code:
    expect('evilexample.com'.endsWith('example.com')).toBe(true);
    // ...which is exactly why the rule must be label-bounded:
    expect(isPhotoHostAllowed('evilexample.com', ['example.com'])).toBe(false);
  });

  it('Test 6b: entries are normalised the same way as the hostname, so a mixed-case or dotted entry in .env still matches', () => {
    expect(isPhotoHostAllowed('cdn.example.com', [' Example.COM. '])).toBe(true);
    expect(isPhotoHostAllowed('example.org', [' Example.COM. ', ''])).toBe(false);
  });

  it('Test 7: the verdict does not depend on the order of the entries, for an accepted host and for a rejected one', () => {
    const forward = ['a.test', 'example.com'];
    const backward = ['example.com', 'a.test'];
    for (const host of ['cdn.example.com', 'example.com', 'sub.a.test']) {
      expect(isPhotoHostAllowed(host, forward)).toBe(true);
      expect(isPhotoHostAllowed(host, backward)).toBe(true);
    }
    for (const host of ['evilexample.com', 'other.test', 'a.test.attacker.test']) {
      expect(isPhotoHostAllowed(host, forward)).toBe(false);
      expect(isPhotoHostAllowed(host, backward)).toBe(false);
    }
  });

  it('Test 7b: an EMPTY list allows any host outside production — the dev escape hatch, pinned here so it reads as a coupling and not as a hole', () => {
    // Safe ONLY because config.ts refuses to start in production with an empty
    // list (see the fail-fast case below). If that case is ever removed, this
    // one stops being a convenience and becomes an open gate.
    expect(isPhotoHostAllowed('anything.test', [])).toBe(true);
    expect(parseAllowedPhotoUrl('https://anything.test/x.jpg', []).ok).toBe(true);
    // The other checks still apply with an empty list.
    expect(parseAllowedPhotoUrl('http://anything.test/x.jpg', [])).toMatchObject({ ok: false, reason: 'scheme' });
  });
});

describe('PHO-05 rejection reasons', () => {
  it('Test 8 (policy): an empty, blank or missing value is `empty` and carries no hostname', () => {
    expect(parseAllowedPhotoUrl('', [ALLOWED])).toEqual({ ok: false, reason: 'empty' });
    expect(parseAllowedPhotoUrl('   ', [ALLOWED])).toEqual({ ok: false, reason: 'empty' });
    // What the call site passes when the payload has neither photoUrl nor param2.
    expect(parseAllowedPhotoUrl(String(undefined ?? undefined ?? ''), [ALLOWED])).toEqual({ ok: false, reason: 'empty' });
  });

  it.each([
    ['empty string', { param3: 'print', param2: '' }],
    ['whitespace', { param3: 'print', param2: '   ' }],
    ['no photoUrl and no param2 at all', { param3: 'print' }],
  ])('Test 8 (queue): %s — slot not written, exactly one log line with the reason, and the job still takes the real no_photo path', (_label, payload) => {
    const { store } = makeStore();
    openSlot(store, JOB);
    const { service, sendPhotoLink } = makeService(store, [ALLOWED]);
    const warnSpy = vi.spyOn(queueLogger, 'warn');

    service.onAgentEvent('file_upload', JOB, payload);

    const lines = warnSpy.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('reason=empty'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(JOB);
    expect(store.getPendingPrint(JOB)?.photoUrl).toBeUndefined();
    expect(sendPhotoLink).not.toHaveBeenCalled();

    expect(finalizeDirectly(service, JOB, 'grace')).toBe(true);
    expect(store.getJob(JOB)?.status).toBe('no_photo');
  });

  it('Test 9 (policy): credentials, scheme and unparseable are three different reasons', () => {
    const list = ['example.com'];
    // A trusted-looking host in the userinfo position would fool a human reader.
    expect(parseAllowedPhotoUrl('https://allowed@example.com/x.jpg', list)).toEqual({
      ok: false,
      reason: 'credentials',
      hostname: 'example.com',
    });
    expect(parseAllowedPhotoUrl('https://user:pw@example.com/x.jpg', list)).toMatchObject({ ok: false, reason: 'credentials' });
    expect(parseAllowedPhotoUrl('http://example.com/x.jpg', list)).toEqual({
      ok: false,
      reason: 'scheme',
      hostname: 'example.com',
    });
    expect(parseAllowedPhotoUrl('javascript:alert(1)', list)).toMatchObject({ ok: false, reason: 'scheme' });
    expect(parseAllowedPhotoUrl('not a url', list)).toEqual({ ok: false, reason: 'unparseable' });
  });

  it('Test 9 (queue): the three reasons are three distinct strings in the log, one line each', () => {
    const cases: Array<[string, string]> = [
      ['https://allowed@example.com/x.jpg', 'reason=credentials'],
      ['http://example.com/x.jpg', 'reason=scheme'],
      ['not a url', 'reason=unparseable'],
    ];
    const seen = new Set<string>();
    for (const [url, token] of cases) {
      const { store } = makeStore();
      openSlot(store, JOB);
      const { service } = makeService(store, ['example.com']);
      const warnSpy = vi.spyOn(queueLogger, 'warn');

      service.onAgentEvent('file_upload', JOB, { param2: url, param3: 'print' });

      const lines = warnSpy.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('reason='));
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain(token);
      expect(store.getPendingPrint(JOB)?.photoUrl).toBeUndefined();
      seen.add(token);
      warnSpy.mockRestore();
    }
    expect(seen.size).toBe(3);
  });
});

describe('PHO-05 second entrance: the walk-in path', () => {
  function walkInSetup(allowedHosts: string[]) {
    const { store } = makeStore();
    store.createEvent({ name: 'E' });
    const eventId = store.listEvents()[0].id;
    store.setActiveEvent(eventId);
    const { service, sendPhotoLink } = makeService(store, allowedHosts);
    // The walk-in write schedules an image-URL resolve; keep it off the network.
    service.bindImageUrlResolver(async () => undefined);
    return { store, eventId, service, sendPhotoLink };
  }

  it('Test 10: a rejected URL writes no event_photo row, mints no WALKIN-* id, and logs the reason', () => {
    const { store, eventId, service, sendPhotoLink } = walkInSetup([ALLOWED]);
    const warnSpy = vi.spyOn(queueLogger, 'warn');

    service.onAgentEvent('file_upload', undefined, { param2: REJECTED_URL, param3: 'print' });

    expect(store.countEventPhotos(eventId)).toBe(0);
    expect(store.listEventPhotos(eventId, { limit: 50, offset: 0 }).some((p) => p.jobId.startsWith('WALKIN-'))).toBe(false);
    const lines = warnSpy.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('host_not_allowed'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(REJECTED_HOST);
    expect(sendPhotoLink).not.toHaveBeenCalled();
  });

  it('Test 10b: control — an allowed URL on the same path IS recorded, so the case above is not vacuous', () => {
    const { store, eventId, service } = walkInSetup([ALLOWED]);

    service.onAgentEvent('file_upload', undefined, { param2: ALLOWED_URL, param3: 'print' });

    expect(store.countEventPhotos(eventId)).toBe(1);
    expect(store.listEventPhotos(eventId, { limit: 50, offset: 0 })[0].jobId).toMatch(/^WALKIN-[0-9a-f]{8}$/);
  });
});

describe('PHO-05 privacy: no URL fragment reaches the log (D-13)', () => {
  // mask() only masks digit runs of 7 or more and does not recognise URLs, so
  // the guarantee has to hold at the call site. The path below carries a long
  // digit run and the userinfo carries a secret: neither may appear.
  const SECRET_URL = `https://operator:hunter2pw@${REJECTED_HOST}${REJECTED_PATH}?token=abc9876543210`;

  it('Test 11: neither the bound-job rejection nor the walk-in rejection logs the URL, the path, the query or the userinfo', () => {
    const { store } = makeStore();
    store.createEvent({ name: 'E' });
    store.setActiveEvent(store.listEvents()[0].id);
    openSlot(store, JOB);
    const { service } = makeService(store, [ALLOWED]);
    service.bindImageUrlResolver(async () => undefined);
    const warnSpy = vi.spyOn(queueLogger, 'warn');
    const infoSpy = vi.spyOn(queueLogger, 'info');

    // Bound-job entrance, for a host that is simply not allowed and for a URL with credentials.
    service.onAgentEvent('file_upload', JOB, { param2: REJECTED_URL, param3: 'print' });
    service.onAgentEvent('file_upload', JOB, { param2: SECRET_URL, param3: 'print' });
    // Walk-in entrance (no job id, booth unbound).
    store.setBoothIdle();
    service.onAgentEvent('file_upload', undefined, { param2: REJECTED_URL, param3: 'print' });
    service.onAgentEvent('file_upload', undefined, { param2: SECRET_URL, param3: 'print' });

    const lines = [...warnSpy.mock.calls, ...infoSpy.mock.calls].map((c) => String(c[0]));
    const rejections = lines.filter((m) => m.includes('reason='));
    expect(rejections).toHaveLength(4);
    for (const line of lines) {
      expect(line).not.toContain(REJECTED_URL);
      expect(line).not.toContain(SECRET_URL);
      expect(line).not.toContain(REJECTED_PATH);
      expect(line).not.toContain('guest-photo');
      expect(line).not.toContain('20261013123456789');
      expect(line).not.toContain('hunter2pw');
      expect(line).not.toContain('operator');
      expect(line).not.toContain('abc9876543210');
      expect(line).not.toContain('https://');
    }
  });
});

describe('PHO-05 configuration: the empty-list hatch is only safe because production refuses to start with it (T-15-04)', () => {
  let envSnapshot: NodeJS.ProcessEnv;

  beforeEach(() => {
    envSnapshot = { ...process.env };
  });

  afterEach(() => {
    process.env = { ...envSnapshot };
  });

  /** Every OTHER production-required key, so a throw can only be about the key under test. */
  function configureEverythingExceptPhotoHosts(): void {
    process.env.NODE_ENV = 'production';
    process.env.AGENT_WS_TOKEN = 'real-agent-token';
    process.env.DB_PASSWORD = 'real-db-password';
    process.env.WEBHOOK_HMAC_SECRET = 'real-webhook-secret';
    process.env.PROXY_IP_WHITELIST = '10.0.0.5,10.0.0.6';
    process.env.DISPLAY_IP_WHITELIST = '10.0.0.20';
    process.env.CMS_IP_WHITELIST = '10.0.0.30';
  }

  it('Test 12a: an empty PHOTO_URL_ALLOWED_HOSTS in production stops the service, and the message names the key and nothing else', () => {
    configureEverythingExceptPhotoHosts();
    delete process.env.PHOTO_URL_ALLOWED_HOSTS;

    let message = '';
    try {
      loadConfig();
    } catch (err) {
      message = (err as Error).message;
    }
    // It must throw for THIS key. A throw caused by some other missing key
    // would make this case green for the wrong reason.
    expect(message).toMatch(/PHOTO_URL_ALLOWED_HOSTS/);
    expect(message).toMatch(/PHO-05/);
    expect(message.split('\n').filter((l) => l.startsWith('  - '))).toHaveLength(1);
  });

  it('Test 12b: a configured list in production starts, is split on commas, and is trimmed', () => {
    configureEverythingExceptPhotoHosts();
    process.env.PHOTO_URL_ALLOWED_HOSTS = ' photos.example , cdn.example ';

    expect(loadConfig().PHOTO_URL_ALLOWED_HOSTS).toEqual(['photos.example', 'cdn.example']);
  });

  it('Test 12c: outside production an empty list loads as [] and the gate lets any https host through — the dev escape hatch the fail-fast above makes unreachable in production', () => {
    process.env.NODE_ENV = 'test';
    delete process.env.PHOTO_URL_ALLOWED_HOSTS;

    const config = loadConfig();
    expect(config.PHOTO_URL_ALLOWED_HOSTS).toEqual([]);
    expect(isPhotoHostAllowed('anything.test', config.PHOTO_URL_ALLOWED_HOSTS)).toBe(true);
  });
});
