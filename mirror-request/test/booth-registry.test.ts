import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { LocalStore } from '../src/state/localStore';
import { hashBoothToken, newBoothToken } from '../src/booth/boothToken';

describe('booth registry (multi-event §5.2–5.3)', () => {
  let dir: string;
  let dbPath: string;
  let store: LocalStore;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'booth-registry-'));
    dbPath = path.join(dir, 'store.sqlite');
    store = new LocalStore(dbPath);
  });

  afterEach(() => {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const rawBooths = () => {
    const db = new Database(dbPath, { readonly: true });
    try {
      return db.prepare('SELECT * FROM booth ORDER BY created_at, id').all() as Array<Record<string, unknown>>;
    } finally {
      db.close();
    }
  };

  it('newBoothToken is 32 random bytes in base64url and hashBoothToken is sha256 hex', () => {
    const a = newBoothToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newBoothToken()).not.toBe(a);
    expect(hashBoothToken('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('create returns the token once and stores only its hash', () => {
    const { id, token } = store.createBooth('Booth A');
    const rows = rawBooths();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id, name: 'Booth A', token_hash: hashBoothToken(token), event_id: null });
    expect(JSON.stringify(rows)).not.toContain(token);
    expect(store.listBooths()).toEqual([{ id, name: 'Booth A', eventId: null, lastSeenAt: null }]);
  });

  it('findBoothByToken matches and refuses a wrong token', () => {
    const a = store.createBooth('A');
    const b = store.createBooth('B');
    expect(store.findBoothByToken(a.token)).toEqual({ id: a.id, eventId: null });
    expect(store.findBoothByToken(b.token)?.id).toBe(b.id);
    expect(store.findBoothByToken('wrong')).toBeUndefined();
    expect(store.findBoothByToken('')).toBeUndefined();
  });

  it('rotate invalidates the old token', () => {
    const { id, token } = store.createBooth('A');
    const fresh = store.rotateBoothToken(id);
    expect(fresh).not.toBe(token);
    expect(store.findBoothByToken(token)).toBeUndefined();
    expect(store.findBoothByToken(fresh)?.id).toBe(id);
    expect(() => store.rotateBoothToken('nope')).toThrow();
  });

  it('one event cannot take two booths', () => {
    const ev = store.createEvent({ name: 'E' });
    const a = store.createBooth('A');
    const b = store.createBooth('B');
    store.attachBooth(a.id, ev.id);
    expect(() => store.attachBooth(b.id, ev.id)).toThrow();
    expect(store.findBoothByToken(a.token)).toEqual({ id: a.id, eventId: ev.id });
    expect(store.findBoothByToken(b.token)?.eventId).toBeNull();
    // Re-attaching the same booth is fine; detaching frees the event.
    store.attachBooth(a.id, ev.id);
    store.attachBooth(a.id, null);
    store.attachBooth(b.id, ev.id);
    expect(store.findBoothByToken(b.token)?.eventId).toBe(ev.id);
    expect(() => store.attachBooth('nope', null)).toThrow();
  });

  it('touchBooth records last seen', () => {
    const { id } = store.createBooth('A');
    store.touchBooth(id, 1234);
    expect(store.listBooths()[0].lastSeenAt).toBe(1234);
  });

  it('ensureDefaultBooth adopts AGENT_WS_TOKEN and the old active event, once', () => {
    const ev = store.createEvent({ name: 'Old' });
    store.setActiveEvent(ev.id);
    store.ensureDefaultBooth('legacy-token');
    expect(store.findBoothByToken('legacy-token')).toEqual({ id: 'default', eventId: ev.id });
    expect(store.listBooths()[0].name).toBe('Booth mặc định');

    // Once: a later boot with another token or another active event changes nothing.
    store.setActiveEvent(null);
    store.ensureDefaultBooth('other-token');
    expect(store.findBoothByToken('other-token')).toBeUndefined();
    expect(store.findBoothByToken('legacy-token')).toEqual({ id: 'default', eventId: ev.id });
    expect(rawBooths()).toHaveLength(1);
  });

  it('ensureDefaultBooth without a token creates nothing', () => {
    store.ensureDefaultBooth(undefined);
    store.ensureDefaultBooth('');
    expect(store.listBooths()).toEqual([]);
  });
});
