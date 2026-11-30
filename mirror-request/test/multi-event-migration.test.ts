import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { LocalStore } from '../src/state/localStore';

// Multi-event schema (Task 2): booth_state and agent_config move from the
// single-row `id = 1` key to `booth_id`, and jobs still open at the upgrade
// are failed 'pre_multi_event' (they belong to no event, so no booth would
// ever take them). The old DDL below is copied from the pre-multi-event
// bootstrap() on purpose: it is what a production file holds today.
const OLD_DDL = `
  CREATE TABLE queue_job (
    id TEXT PRIMARY KEY,
    registration_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    queued_at INTEGER NOT NULL,
    dispatched_at INTEGER,
    acknowledged_at INTEGER,
    session_started_at INTEGER,
    session_ended_at INTEGER,
    completed_at INTEGER,
    ack_error_message TEXT,
    stall_reason TEXT,
    retries INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE booth_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    state TEXT NOT NULL DEFAULT 'IDLE',
    updated_at TEXT NOT NULL DEFAULT 'now',
    current_job_id TEXT,
    attempt_open INTEGER NOT NULL DEFAULT 0,
    attempt_no INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE agent_config (
    id            INTEGER PRIMARY KEY CHECK (id = 1),
    current_json  TEXT NOT NULL,
    previous_json TEXT,
    updated_at    TEXT NOT NULL DEFAULT 'now'
  );
`;

const tmpDirs: string[] = [];
const openStores: LocalStore[] = [];

function tmpDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'multi-event-migration-'));
  tmpDirs.push(dir);
  return path.join(dir, 'test.sqlite');
}

function open(dbPath: string): LocalStore {
  const store = new LocalStore(dbPath);
  openStores.push(store);
  return store;
}

function createOldDb(dbPath: string): void {
  const raw = new Database(dbPath);
  raw.exec(OLD_DDL);
  raw
    .prepare("INSERT INTO booth_state (id, state, updated_at, current_job_id, attempt_open, attempt_no) VALUES (1, 'BUSY', ?, 'J1', 1, 2)")
    .run('2026-11-30T00:00:00.000Z');
  raw
    .prepare("INSERT INTO agent_config (id, current_json, previous_json, updated_at) VALUES (1, ?, ?, 'x')")
    .run('{"logLevel":"warn"}', '{"logLevel":"info"}');
  const job = raw.prepare("INSERT INTO queue_job (id, registration_id, status, queued_at) VALUES (?, ?, ?, ?)");
  job.run('Q1', 'R1', 'queued', 1);
  job.run('P1', 'R2', 'in_progress', 2);
  job.run('C1', 'R3', 'completed', 3);
  raw.close();
}

function rows(dbPath: string, sql: string): unknown[] {
  const raw = new Database(dbPath, { readonly: true });
  try {
    return raw.prepare(sql).all();
  } finally {
    raw.close();
  }
}

afterEach(() => {
  for (const s of openStores.splice(0)) s.close();
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('multi-event schema migration', () => {
  it("upgrading a store with the old single-row booth_state keeps its state under booth 'default'", () => {
    const dbPath = tmpDbPath();
    createOldDb(dbPath);
    const store = open(dbPath);

    expect(rows(dbPath, "SELECT booth_id, state, current_job_id, attempt_open, attempt_no FROM booth_state")).toEqual([
      { booth_id: 'default', state: 'BUSY', current_job_id: 'J1', attempt_open: 1, attempt_no: 2 },
    ]);
    expect(store.getBoothState()).toBe('BUSY');
    expect(store.getBoothCurrentJobId()).toBe('J1');

    expect(rows(dbPath, 'SELECT booth_id, current_json, previous_json FROM agent_config')).toEqual([
      { booth_id: 'default', current_json: '{"logLevel":"warn"}', previous_json: '{"logLevel":"info"}' },
    ]);
    expect(store.getAgentConfig()).toEqual({ logLevel: 'warn' });
  });

  it('open jobs at upgrade are failed pre_multi_event, finished jobs untouched, no row deleted', () => {
    const dbPath = tmpDbPath();
    createOldDb(dbPath);
    open(dbPath);

    expect(rows(dbPath, 'SELECT id, status, stall_reason, event_id FROM queue_job ORDER BY id')).toEqual([
      { id: 'C1', status: 'completed', stall_reason: null, event_id: null },
      { id: 'P1', status: 'failed', stall_reason: 'pre_multi_event', event_id: null },
      { id: 'Q1', status: 'failed', stall_reason: 'pre_multi_event', event_id: null },
    ]);
  });

  it('a fresh store runs the close step on nothing', () => {
    const dbPath = tmpDbPath();
    const store = open(dbPath);
    store.enqueueJob({ id: 'NEW1', queued_at: Date.now() });

    expect(store.getJob('NEW1')?.status).toBe('queued');
    expect(rows(dbPath, "SELECT name FROM schema_version WHERE name = 'multi_event.close_open_jobs'")).toHaveLength(1);
  });

  it('a fresh store has the new tables and columns', () => {
    const dbPath = tmpDbPath();
    open(dbPath);
    const cols = (t: string) => (rows(dbPath, `PRAGMA table_info(${t})`) as Array<{ name: string; pk: number }>);

    expect(cols('event').map((c) => c.name)).toEqual(expect.arrayContaining(['ets_event_code', 'opened_at', 'is_open']));
    expect(cols('booth').map((c) => c.name)).toEqual(['id', 'name', 'token_hash', 'event_id', 'created_at', 'last_seen_at']);
    expect(cols('queue_job').map((c) => c.name)).toContain('event_id');
    expect(cols('booth_state').find((c) => c.pk === 1)?.name).toBe('booth_id');
    expect(cols('agent_config').find((c) => c.pk === 1)?.name).toBe('booth_id');

    const raw = new Database(dbPath);
    try {
      const ev = raw.prepare("INSERT INTO event (id, name, ets_event_code, created_at, updated_at) VALUES (?, ?, ?, 0, 0)");
      ev.run('E1', 'one', 'ETS1');
      ev.run('E2', 'two', null);
      ev.run('E3', 'three', null);
      expect(() => ev.run('E4', 'four', 'ETS1')).toThrow();
      expect((raw.prepare("SELECT is_open FROM event WHERE id = 'E1'").get() as { is_open: number }).is_open).toBe(0);
    } finally {
      raw.close();
    }
  });

  it('the migration is idempotent', () => {
    const dbPath = tmpDbPath();
    createOldDb(dbPath);
    open(dbPath).close();
    openStores.length = 0;
    const snapshot = (): unknown[] => [
      rows(dbPath, 'SELECT * FROM queue_job ORDER BY id'),
      rows(dbPath, 'SELECT * FROM booth_state'),
      rows(dbPath, 'SELECT * FROM agent_config'),
      rows(dbPath, 'SELECT version, name, applied_at FROM schema_version ORDER BY version'),
    ];
    const before = snapshot();
    open(dbPath);
    expect(snapshot()).toEqual(before);
  });
});
