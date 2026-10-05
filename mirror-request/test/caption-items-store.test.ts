import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { DEFAULT_EVENT_CONFIG, LocalStore } from '../src/state/localStore';

/**
 * D999.2-01/D999.2-02/D999.2-03: the `caption_items` column, its backfill, and
 * its projection.
 *
 * Every case runs against a REAL temp-file database built in its PRE-PHASE
 * shape and then SEEDED, following local-store-event-toggles.test.ts's harness
 * exactly. A migration proved only against an empty table proves nothing about
 * the file this service opens tonight — and this particular migration derives
 * its output from existing row content, so an empty table would not exercise
 * the interesting half at all.
 */
describe('LocalStore — event.caption_items migration and projection (D999.2-01..03)', () => {
  let dir: string;
  let dbPath: string;
  let store: LocalStore | undefined;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-caption-items-'));
    dbPath = path.join(dir, 'test.sqlite');
    store = undefined;
  });

  afterEach(() => {
    if (store) {
      try { store.close(); } catch { /* already closed */ }
      store = undefined;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /**
   * The `event` table as it stood immediately BEFORE this phase: it already
   * has guest_name_template and caption_position (999.1 and 411422b), and it
   * does not have caption_items. Rebuilt with a direct handle so the next
   * LocalStore open runs the ALTER TABLE path, not the CREATE TABLE path.
   */
  function rebuildAsPrePhaseEventTable(): void {
    const raw = new Database(dbPath);
    raw.exec('DROP TABLE event');
    // STO-04: schema_version records which migrations ran, and this helper rolls
    // `event` back to a shape from before several of them. A database that old
    // has no version rows for those columns, so forget them too — otherwise
    // migrate() correctly skips versions it believes are already applied.
    raw.exec("DELETE FROM schema_version WHERE name LIKE 'event.%'");
    raw.exec(`
      CREATE TABLE event (
        id                  TEXT PRIMARY KEY,
        name                TEXT NOT NULL,
        logo_url            TEXT,
        background_url      TEXT,
        color_dominant      TEXT,
        color_secondary     TEXT,
        color_accent        TEXT,
        color_text          TEXT,
        color_text_muted    TEXT,
        font_choice         TEXT NOT NULL DEFAULT 'system-ui',
        idle_heading        TEXT,
        idle_sub            TEXT,
        qr_image_url        TEXT,
        qr_cta_text         TEXT,
        photo_count         INTEGER,
        photo_duration_ms   INTEGER,
        layout_style        TEXT NOT NULL DEFAULT 'stage_sidebar',
        show_guest_name     INTEGER NOT NULL DEFAULT 1,
        hero_enabled        INTEGER NOT NULL DEFAULT 1,
        guest_name_template TEXT NOT NULL DEFAULT '{guest_name}',
        caption_position    TEXT NOT NULL DEFAULT 'bottom-left',
        photo_fit           TEXT NOT NULL DEFAULT 'contain',
        caption_mode        TEXT NOT NULL DEFAULT 'sequential',
        custom_css          TEXT NOT NULL DEFAULT '',
        background_overlay  INTEGER NOT NULL DEFAULT 72,
        created_at          INTEGER NOT NULL,
        updated_at          INTEGER NOT NULL
      );
    `);
    const now = Date.now();
    const insert = raw.prepare(
      `INSERT INTO event (id, name, guest_name_template, caption_position, created_at, updated_at)
       VALUES (@id, @name, @guest_name_template, @caption_position, @created_at, @updated_at)`,
    );
    // The shape this repo's own production row actually had on 2026-08-20:
    // one sponsor sentence, bottom-centre.
    insert.run({
      id: 'evt-single',
      name: 'AkzoNobel',
      guest_name_template: 'Cảm ơn {guest_name} đã cháy hết mình cùng AkzoNobel',
      caption_position: 'bottom-center',
      created_at: now,
      updated_at: now,
    });
    // A multi-line list with blank lines and ragged indentation — what an
    // operator's textarea looks like after a few edits.
    insert.run({
      id: 'evt-multi',
      name: 'Tiệc cưới Ánh & Dương',
      guest_name_template: 'Chúc mừng {guest_name}\n\n   Rực rỡ quá {guest_name}   \nCảm ơn bạn đã đến\n',
      caption_position: 'top-right',
      created_at: now,
      updated_at: now,
    });
    // Never customised: the shipped default is a single token line.
    insert.run({
      id: 'evt-default',
      name: 'Sinh nhật Bảo Châu',
      guest_name_template: '{guest_name}',
      caption_position: 'bottom-left',
      created_at: now,
      updated_at: now,
    });
    raw.close();
  }

  function open(): LocalStore {
    store = new LocalStore(dbPath);
    return store;
  }

  function reopen(): LocalStore {
    store!.close();
    store = new LocalStore(dbPath);
    return store;
  }

  it('adds the column and backfills one item per non-empty line, in order', () => {
    open().close();
    rebuildAsPrePhaseEventTable();
    const s = open();

    expect(s.getEventConfig('evt-single')!.captionItems).toEqual([
      { text: 'Cảm ơn {guest_name} đã cháy hết mình cùng AkzoNobel', enabled: true, weight: 1, position: 'bottom-center' },
    ]);
    expect(s.getEventConfig('evt-multi')!.captionItems.map((i) => i.text)).toEqual([
      'Chúc mừng {guest_name}',
      'Rực rỡ quá {guest_name}',
      'Cảm ơn bạn đã đến',
    ]);
  });

  it('gives every backfilled item the row\'s OWN caption_position, not the shipped default', () => {
    open().close();
    rebuildAsPrePhaseEventTable();
    const s = open();
    // This is what makes D999.2-03 true: an operator who never opens the new
    // form must see no pixel change, and position is the one event-level
    // setting the renderer reads per item.
    expect(s.getEventConfig('evt-multi')!.captionItems.every((i) => i.position === 'top-right')).toBe(true);
    expect(s.getEventConfig('evt-single')!.captionItems[0].position).toBe('bottom-center');
  });

  it('leaves guest_name_template intact — migrations here are additive only (D999.2-02)', () => {
    open().close();
    rebuildAsPrePhaseEventTable();
    const s = open();
    expect(s.getEventConfig('evt-multi')!.guestNameTemplate).toBe(
      'Chúc mừng {guest_name}\n\n   Rực rỡ quá {guest_name}   \nCảm ơn bạn đã đến\n',
    );
    expect(s.getEventConfig('evt-single')!.guestNameTemplate).toBe(
      'Cảm ơn {guest_name} đã cháy hết mình cùng AkzoNobel',
    );
  });

  it('is idempotent: reopening does not re-derive or duplicate the list', () => {
    open().close();
    rebuildAsPrePhaseEventTable();
    const first = open().getEventConfig('evt-multi')!.captionItems;
    // An operator edit AFTER the migration must survive the next boot. If the
    // ADD COLUMN and the backfill were split into two guards, this edit would
    // be silently overwritten from guest_name_template on every restart.
    store!.updateEvent('evt-multi', {
      caption_items: JSON.stringify([{ text: 'Chỉ một câu thôi', enabled: true, weight: 3 }]),
    });
    const after = reopen().getEventConfig('evt-multi')!.captionItems;
    expect(first).toHaveLength(3);
    expect(after).toEqual([{ text: 'Chỉ một câu thôi', enabled: true, weight: 3 }]);
  });

  it('projects a corrupt column as an empty list instead of throwing', () => {
    const s = open();
    s.createEvent({ name: 'Corrupt' });
    const id = s.listEvents()[0].id;
    const raw = new Database(dbPath);
    for (const bad of ['not json at all', '{"text":"an object, not an array"}', '[1,2,3]', '[{"noText":true}]']) {
      raw.prepare('UPDATE event SET caption_items = ? WHERE id = ?').run(bad, id);
      // A display surface must not go down over one bad row.
      expect(() => s.getEventConfig(id)).not.toThrow();
      expect(s.getEventConfig(id)!.captionItems).toEqual([]);
    }
    raw.close();
  });

  it('drops members the contract does not name, and a braced css (D999.2-09 defence in depth)', () => {
    const s = open();
    s.createEvent({ name: 'Hand edited' });
    const id = s.listEvents()[0].id;
    const raw = new Database(dbPath);
    raw.prepare('UPDATE event SET caption_items = ? WHERE id = ?').run(
      JSON.stringify([
        { text: 'Câu hợp lệ', css: 'color:red', somethingElse: 'dropped', weight: 99 },
        { text: 'Câu thoát scope', css: '} body{display:none' },
      ]),
      id,
    );
    const items = s.getEventConfig(id)!.captionItems;
    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({ text: 'Câu hợp lệ', css: 'color:red' });
    // Out-of-range weight dropped, unknown member dropped, and the braced CSS
    // dropped while the caption itself survives — losing a style is
    // recoverable, letting an item escape its generated block is not.
    expect(items[1]).toEqual({ text: 'Câu thoát scope' });
    raw.close();
  });

  it('defaults to an empty list on a fresh database (D999.2-01)', () => {
    const s = open();
    s.createEvent({ name: 'Mới tinh' });
    expect(s.getEventConfig(s.listEvents()[0].id)!.captionItems).toEqual([]);
    expect(DEFAULT_EVENT_CONFIG.captionItems).toEqual([]);
  });
});
