import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import { DBPoller } from '../src/ingestion/dbPoller';
import logger from '../src/logging/logger';

// Multi-event §5.1: the VIEW carries the ticket's ets_web event (ets_event_id,
// ets_event_code); the poller reads both and stores them on the registration.
// Spy harness from db-poller-status.test.ts (mysql2 is loaded lazily, so its
// createPool export is spied on directly).
const nodeRequire = createRequire(import.meta.url);
const mysql2Promise = nodeRequire('mysql2/promise');

const DB = { host: 'h', port: 3306, database: 'd', user: 'u', password: 'p' };

const ROW = {
  id: 'reg-evt-1',
  name: 'Nguyen Van A',
  email: 'a@example.com',
  phone: '0900000000',
  mode: 'print',
  registered_at: '2026-11-30 10:00:00.000000',
  ets_event_id: 42,
  ets_event_code: 'EVT42',
};

describe('DBPoller event columns (multi-event §5.1)', () => {
  let dir: string;
  let store: LocalStore;
  let queryMock: ReturnType<typeof vi.fn>;
  let poller: DBPoller | undefined;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'db-poller-event-'));
    store = new LocalStore(path.join(dir, 'test.sqlite'));
    queryMock = vi.fn().mockResolvedValue([[]]);
    const getConnection = vi.fn().mockResolvedValue({ query: queryMock, release: vi.fn() });
    vi.spyOn(mysql2Promise, 'createPool').mockReturnValue({ getConnection, end: vi.fn().mockResolvedValue(undefined) });
    vi.useFakeTimers();
    poller = undefined;
  });

  afterEach(() => {
    poller?.stop();
    vi.useRealTimers();
    vi.restoreAllMocks();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  async function runOneCycle(): Promise<DBPoller> {
    poller = new DBPoller(3000, 50, store, DB);
    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    return poller;
  }

  it('the poller selects ets_event_id and ets_event_code and stores them on the registration', async () => {
    queryMock.mockResolvedValueOnce([[ROW]]);
    await runOneCycle();

    const sql = (queryMock.mock.calls[0][0] as { sql: string }).sql;
    expect(sql).toContain('ets_event_id');
    expect(sql).toContain('ets_event_code');
    const reg = store.getRegistration(ROW.id);
    expect(reg?.ets_event_id).toBe(42);
    expect(reg?.ets_event_code).toBe('EVT42');
  });

  it('the poller passes routing with the event code to ingestRegistration', async () => {
    const spy = vi.spyOn(store, 'ingestRegistration');
    queryMock.mockResolvedValueOnce([[ROW, { ...ROW, id: 'reg-evt-2', ets_event_id: null, ets_event_code: null }]]);
    await runOneCycle();

    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[0][1]).toEqual({ etsEventCode: 'EVT42' });
    expect(spy.mock.calls[1][1]).toEqual({ etsEventCode: null });
    expect(store.getRegistration('reg-evt-2')?.ets_event_code).toBeNull();
  });

  it('an old VIEW without the event columns stops the poller with a clear status', async () => {
    const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => logger);
    const err = Object.assign(new Error("Unknown column 'ets_event_id' in 'field list'"), { code: 'ER_BAD_FIELD_ERROR' });
    queryMock.mockRejectedValue(err);
    const p = await runOneCycle();

    // Existing failure path: counted, never stamped as success, nothing ingested.
    expect(p.getStatus().consecutiveFailures).toBe(1);
    expect(p.getStatus().lastSuccessAt).toBeNull();
    // /health reads this flag, never the error text.
    expect(p.getStatus().viewMissingColumns).toBe(true);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('ets_event_id'));
    expect(store.getCursor('registrations')).toBeFalsy();
  });
});
