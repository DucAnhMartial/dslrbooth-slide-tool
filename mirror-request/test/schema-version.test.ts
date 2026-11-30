import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { LocalStore, MIGRATIONS } from '../src/state/localStore';

/**
 * STO-04 — `schema_version` and an identified, ordered migration list.
 *
 * The state that matters most is the one production is really in: all 20
 * columns already exist and `schema_version` does not. Test 3 builds exactly
 * that, and a `duplicate column name` there is the signature of a dropped
 * `PRAGMA table_info` guard — the one mistake that would make the service
 * unable to open its own database.
 *
 * Every test builds its own file under os.tmpdir() and removes it in
 * afterEach. None of them touches data/extension-service.sqlite (D-06).
 */
describe('schema_version and the migration list (STO-04)', () => {
  let dir: string;
  let store: LocalStore | undefined;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'schema-version-'));
    store = undefined;
  });

  afterEach(() => {
    store?.close();
    store = undefined;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function readVersions(dbPath: string): Array<{ version: number; name: string; applied_at: number }> {
    const db = new Database(dbPath, { readonly: true });
    try {
      return db
        .prepare('SELECT version, name, applied_at FROM schema_version ORDER BY version')
        .all() as Array<{ version: number; name: string; applied_at: number }>;
    } finally {
      db.close();
    }
  }

  function countRows(dbPath: string, table: string): number {
    const db = new Database(dbPath, { readonly: true });
    try {
      return (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
    } finally {
      db.close();
    }
  }

  it('1. a NEW file ends with MAX(version) = COUNT(*) = MIGRATIONS.length and a gapless 1..N', () => {
    const dbPath = path.join(dir, 'fresh.db');
    new LocalStore(dbPath).close();

    const db = new Database(dbPath, { readonly: true });
    const agg = db.prepare('SELECT MAX(version) AS m, COUNT(*) AS c FROM schema_version').get() as { m: number; c: number };
    db.close();

    expect(MIGRATIONS.length).toBe(29);
    expect(agg.m).toBe(MIGRATIONS.length);
    expect(agg.c).toBe(MIGRATIONS.length);
    expect(readVersions(dbPath).map((r) => r.version)).toEqual(MIGRATIONS.map((_, i) => i + 1));
  });

  it('2. opening the same file again records nothing: COUNT(*) and every applied_at are unchanged', () => {
    const dbPath = path.join(dir, 'twice.db');
    new LocalStore(dbPath).close();
    const before = readVersions(dbPath);

    new LocalStore(dbPath).close();
    const after = readVersions(dbPath);

    expect(after.length).toBe(before.length);
    // applied_at is DATA: if it moved, a version was written a second time and
    // migrate() is not idempotent at the data level.
    expect(after).toEqual(before);
  });

  it('3. ADOPTION: a database with every column but NO schema_version rows opens without throwing and loses no rows', () => {
    const dbPath = path.join(dir, 'adopt.db');
    const seed = new LocalStore(dbPath);
    for (let i = 0; i < 5; i += 1) {
      seed.upsertRegistration({
        id: `reg-${i}`, name: `guest ${i}`, email: `g${i}@example.invalid`, phone: `0000${i}`,
        mode: 'photo', registered_at: '2026-01-01T00:00:00Z',
      });
      seed.enqueueJob({ id: `reg-${i}`, queued_at: 1000 + i });
    }
    seed.createEvent({ name: 'adoption event' });
    seed.close();

    // Simulate production exactly: columns all present, schema_version empty.
    const raw = new Database(dbPath);
    raw.exec('DELETE FROM schema_version');
    raw.close();

    const registrationBefore = countRows(dbPath, 'registration');
    const queueBefore = countRows(dbPath, 'queue_job');
    const eventBefore = countRows(dbPath, 'event');
    expect(registrationBefore).toBe(5);
    expect(queueBefore).toBe(5);
    expect(eventBefore).toBeGreaterThanOrEqual(1);

    expect(() => {
      store = new LocalStore(dbPath);
    }).not.toThrow();
    store?.close();
    store = undefined;

    expect(readVersions(dbPath).length).toBe(MIGRATIONS.length);
    expect(countRows(dbPath, 'registration')).toBe(registrationBefore);
    expect(countRows(dbPath, 'queue_job')).toBe(queueBefore);
    expect(countRows(dbPath, 'event')).toBe(eventBefore);
  });

  it('4. control: MIGRATIONS[0].up() run twice on a raw connection does not throw (its guard is intact)', () => {
    const dbPath = path.join(dir, 'guard.db');
    new LocalStore(dbPath).close();

    const raw = new Database(dbPath);
    try {
      // registration.received_at already exists, so this must be a no-op both
      // times. `duplicate column name` here means the guard was dropped.
      expect(() => MIGRATIONS[0].up(raw)).not.toThrow();
      expect(() => MIGRATIONS[0].up(raw)).not.toThrow();
    } finally {
      raw.close();
    }
  });

  it('4b. every up() is a no-op on a database that already has all its columns', () => {
    const dbPath = path.join(dir, 'guard-all.db');
    new LocalStore(dbPath).close();

    const raw = new Database(dbPath);
    try {
      for (const m of MIGRATIONS) {
        expect(() => m.up(raw), `migration ${m.version} ${m.name}`).not.toThrow();
      }
    } finally {
      raw.close();
    }
  });

  it('5. versions are 1..N, names are unique <table>.<column> (bar the one data step), and each names a column that really exists', () => {
    expect(MIGRATIONS.map((m) => m.version)).toEqual(MIGRATIONS.map((_, i) => i + 1));
    const names = MIGRATIONS.map((m) => m.name);
    expect(new Set(names).size).toBe(names.length);

    const dbPath = path.join(dir, 'names.db');
    new LocalStore(dbPath).close();
    const db = new Database(dbPath, { readonly: true });
    try {
      for (const name of names) {
        // The one data-only step: it adds no column, it fails the jobs left open at the upgrade.
        if (name === 'multi_event.close_open_jobs') continue;
        expect(name).toMatch(/^[a-z_]+\.[A-Za-z_]+$/);
        const [table, column] = name.split('.');
        const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
        expect(cols.map((c) => c.name), name).toContain(column);
      }
    } finally {
      db.close();
    }
  });

  it('6. the caption_items backfill does NOT re-derive: an operator edit survives a reopen, with or without schema_version', () => {
    const dbPath = path.join(dir, 'caption.db');
    const seed = new LocalStore(dbPath);
    const ev = seed.createEvent({ name: 'caption event' });
    seed.close();

    // A guest_name_template that WOULD produce two items if the backfill ran
    // again, and caption_items set to '[]' as an operator edit.
    const raw = new Database(dbPath);
    raw.prepare("UPDATE event SET guest_name_template = 'Line one\nLine two', caption_items = '[]' WHERE id = ?").run(ev.id);
    raw.close();

    // (a) schema_version intact: the version is skipped.
    new LocalStore(dbPath).close();
    let check = new Database(dbPath, { readonly: true });
    expect((check.prepare('SELECT caption_items AS c FROM event WHERE id = ?').get(ev.id) as { c: string }).c).toBe('[]');
    check.close();

    // (b) schema_version wiped (production adoption): the up() runs, and its
    // guard — the column that records the backfill already ran — must hold.
    const wipe = new Database(dbPath);
    wipe.exec('DELETE FROM schema_version');
    wipe.close();
    new LocalStore(dbPath).close();
    check = new Database(dbPath, { readonly: true });
    expect((check.prepare('SELECT caption_items AS c FROM event WHERE id = ?').get(ev.id) as { c: string }).c).toBe('[]');
    check.close();
  });

  it('7. a legacy database MISSING columns gets them added, backfilled once, and every version recorded', () => {
    const dbPath = path.join(dir, 'legacy.db');
    const seed = new LocalStore(dbPath);
    const ev = seed.createEvent({ name: 'legacy event' });
    seed.close();

    const raw = new Database(dbPath);
    raw.prepare("UPDATE event SET guest_name_template = 'Alpha\n\nBeta' WHERE id = ?").run(ev.id);
    // Test-only: shape the file like one written before these columns existed.
    raw.exec('ALTER TABLE registration DROP COLUMN received_at');
    raw.exec('ALTER TABLE booth_state DROP COLUMN attempt_no');
    raw.exec('ALTER TABLE pending_print DROP COLUMN approved_at');
    raw.exec('ALTER TABLE event_photo DROP COLUMN image_url');
    raw.exec('ALTER TABLE event DROP COLUMN caption_items');
    raw.exec('DELETE FROM schema_version');
    raw.close();

    new LocalStore(dbPath).close();

    const db = new Database(dbPath, { readonly: true });
    try {
      const has = (table: string, column: string) =>
        (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).some((c) => c.name === column);
      expect(has('registration', 'received_at')).toBe(true);
      expect(has('booth_state', 'attempt_no')).toBe(true);
      expect(has('pending_print', 'approved_at')).toBe(true);
      expect(has('event_photo', 'image_url')).toBe(true);
      expect(has('event', 'caption_items')).toBe(true);

      const items = JSON.parse(
        (db.prepare('SELECT caption_items AS c FROM event WHERE id = ?').get(ev.id) as { c: string }).c,
      ) as Array<{ text: string }>;
      expect(items.map((i) => i.text)).toEqual(['Alpha', 'Beta']);
    } finally {
      db.close();
    }
    expect(readVersions(dbPath).length).toBe(MIGRATIONS.length);
  });

  it('8. one transaction per migration: a failing up() rolls back its own work and leaves 1..k-1 recorded', () => {
    const dbPath = path.join(dir, 'partial.db');
    new LocalStore(dbPath).close();
    const raw = new Database(dbPath);
    raw.exec('DELETE FROM schema_version');
    raw.close();

    const failing = 5; // 1-based version that will blow up after doing real DDL
    const original = MIGRATIONS[failing - 1];
    const mutable = MIGRATIONS as unknown as Array<{ version: number; name: string; up: (db: Database.Database) => void }>;
    mutable[failing - 1] = {
      ...original,
      up: (db) => {
        db.exec('ALTER TABLE registration ADD COLUMN zz_probe TEXT');
        throw new Error('boom');
      },
    };
    try {
      expect(() => new LocalStore(dbPath)).toThrow('boom');
    } finally {
      mutable[failing - 1] = original;
    }

    // Earlier migrations are recorded, the failing one and later ones are not.
    expect(readVersions(dbPath).map((r) => r.version)).toEqual([1, 2, 3, 4]);
    const db = new Database(dbPath, { readonly: true });
    try {
      const cols = (db.prepare('PRAGMA table_info(registration)').all() as Array<{ name: string }>).map((c) => c.name);
      // The DDL done inside the failed migration was rolled back with its version.
      expect(cols).not.toContain('zz_probe');
    } finally {
      db.close();
    }

    // A later, healthy open resumes exactly where the failed one stopped.
    new LocalStore(dbPath).close();
    expect(readVersions(dbPath).length).toBe(MIGRATIONS.length);
  });
});
