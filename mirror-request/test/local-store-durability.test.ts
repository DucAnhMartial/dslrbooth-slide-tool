import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { LocalStore } from '../src/state/localStore';

/**
 * STO-02 — `PRAGMA synchronous` must read 2 (FULL) through the connection
 * LocalStore opens.
 *
 * Why a file that is ALREADY in WAL is the case that matters: the SQLite build
 * inside better-sqlite3 is compiled with SQLITE_DEFAULT_WAL_SYNCHRONOUS=1, which
 * only takes effect once the database is in WAL mode. A brand-new, not-yet-WAL
 * file reads 2 by default, so a test that only opens a fresh file can be green
 * while proving nothing. The reopen test is the real one; the raw-connection
 * control proves the measurement can see the difference at all.
 *
 * None of these tests touches data/extension-service.sqlite.
 */
describe('LocalStore durability pragmas (STO-02)', () => {
  let dir: string;
  let store: LocalStore | undefined;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durability-'));
    store = undefined;
  });

  afterEach(() => {
    store?.close();
    store = undefined;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('a store just opened on a NEW file reads synchronous = 2 (FULL)', () => {
    store = new LocalStore(path.join(dir, 'fresh.db'));
    expect(store.pragmaSnapshot().synchronous).toBe(2);
  });

  it('a store reopened on a file ALREADY in WAL reads synchronous = 2 (FULL)', () => {
    const dbPath = path.join(dir, 'reopened.db');
    new LocalStore(dbPath).close();

    store = new LocalStore(dbPath);
    expect(store.pragmaSnapshot().synchronous).toBe(2);
  });

  it('journal_mode stays wal on both the first open and the reopen', () => {
    const dbPath = path.join(dir, 'wal.db');
    const first = new LocalStore(dbPath);
    expect(first.pragmaSnapshot().journalMode).toBe('wal');
    first.close();

    store = new LocalStore(dbPath);
    expect(store.pragmaSnapshot().journalMode).toBe('wal');
  });

  it('control: a raw better-sqlite3 connection on a WAL file that sets no synchronous reads 1 (NORMAL)', () => {
    const dbPath = path.join(dir, 'control.db');
    new LocalStore(dbPath).close();

    const raw = new Database(dbPath);
    try {
      raw.pragma('journal_mode = WAL');
      // If this reads 2, the better-sqlite3 build on this machine no longer
      // carries SQLITE_DEFAULT_WAL_SYNCHRONOUS=1 and the tests above prove nothing.
      expect(raw.pragma('synchronous', { simple: true })).toBe(1);
    } finally {
      raw.close();
    }
  });

  it('a real write still commits and reads back after the pragma change', () => {
    store = new LocalStore(path.join(dir, 'write.db'));
    store.upsertRegistration({
      id: 'durability-1',
      name: 'Durability Probe',
      email: 'probe@example.invalid',
      phone: '',
      mode: 'photo',
      registered_at: '2026-10-04T00:00:00.000Z',
    });
    expect(store.getRegistration('durability-1')?.id).toBe('durability-1');
  });
});
