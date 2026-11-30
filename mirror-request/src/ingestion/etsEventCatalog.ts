import mysql from 'mysql2/promise';
import type { DBPollerDbConfig } from './dbPoller';

/** One ets_web event as VIEW photobooth.ets_events exposes it (docs/migrations/08-ets-events.sql). */
export interface EtsEvent {
  id: number;
  eventCode: string;
  name: string;
  startTime: string | null;
}

export interface EtsEventCatalog {
  /** Rejects when the VIEW cannot be read (not created yet, DB down). */
  list(): Promise<EtsEvent[]>;
}

interface QueryPool {
  query(sql: string): Promise<unknown>;
}

/**
 * Read-only list the CMS offers when linking an event, so an event code is
 * picked rather than typed. Its own one-connection pool, created on first use,
 * like viewHealthProbe's: the poller's pool is private.
 */
export function createEtsEventCatalog(
  db: DBPollerDbConfig,
  makePool: () => QueryPool = () => mysql.createPool({ ...db, waitForConnections: true, connectionLimit: 1 }),
): EtsEventCatalog {
  let pool: QueryPool | null = null;
  return {
    async list() {
      pool ??= makePool();
      const [rows] = (await pool.query(
        'SELECT id, event_code, name, start_time FROM ets_events ORDER BY start_time DESC LIMIT 500',
      )) as [Array<{ id: number; event_code: string; name: string | null; start_time: string | null }>];
      return rows.map((r) => ({
        id: Number(r.id),
        eventCode: String(r.event_code).trim(),
        name: r.name ?? '',
        startTime: r.start_time ?? null,
      }));
    },
  };
}
