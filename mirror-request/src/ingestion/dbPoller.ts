import mysql, { type Pool, type PoolConnection } from 'mysql2/promise';
import { getStore } from '../state/localStore';
import logger from '../logging/logger';

export interface DBPollerDbConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

/**
 * The three states the poller can be in, as an enum and nothing else: this
 * value crosses into the /health body, and that surface carries no host, user,
 * password or error text (see the header of src/ops/healthRoute.ts).
 */
export type DBPollerState = 'disabled' | 'unavailable' | 'running';

export interface DBPollerStatus {
  state: DBPollerState;
  /** Epoch ms of the last poll that COMPLETED without throwing, or null. */
  lastSuccessAt: number | null;
  /** Consecutive cycles that threw since the last success. */
  consecutiveFailures: number;
  intervalMs: number;
  /** D4: rows the last hourly reconciliation had to ingest (the overlap missed them). */
  reconcileRecovered: number;
  /** Multi-event §6: the last cycle failed because the VIEW lacks a column (07-registrations-event.sql not run). */
  viewMissingColumns: boolean;
}

type SourceRow = {
  id: string; name: string; email: string; phone: string; mode: string; registered_at: string;
  ets_event_id: number | null; ets_event_code: string | null;
};

const OVERLAP_MS = 10 * 60_000;
const OVERLAP_EVERY_MS = 60_000;
const RECONCILE_WINDOW_MS = 24 * 60 * 60_000;
const RECONCILE_EVERY_MS = 60 * 60_000;

/**
 * Shifts a VIEW `registered_at` string ('YYYY-MM-DD HH:MM:SS[.ffffff]') by
 * deltaMs, reading and writing it as naive time so the MySQL timezone never
 * matters. The result compares lexicographically with the column.
 */
export function shiftSourceTime(value: string, deltaMs: number): string {
  const ms = Date.parse(value.slice(0, 19).replace(' ', 'T') + 'Z');
  return Number.isNaN(ms) ? value : new Date(ms + deltaMs).toISOString().slice(0, 19).replace('T', ' ');
}

export class DBPoller {
  private intervalMs: number;
  private batchSize: number;
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private polling = false;
  private pool: Pool | null;
  private store: ReturnType<typeof getStore>;
  private dbConfig: DBPollerDbConfig;
  // OBS-04 (audit H6): the poller's OWN health, kept apart from the stored
  // poll cursor on purpose. The cursor moves only when a NEW registration row
  // arrives (setCursor below runs only for records.length > 0), so "the cursor
  // is old" is the NORMAL state outside event hours and must never be read as
  // "ingestion is dead". `lastSuccessAt` is stamped by every poll that
  // completes - rows or no rows - and is the only thing /health reads.
  private lastSuccessAt: number | null = null;
  private consecutiveFailures = 0;
  private viewMissingColumns = false;
  private pollerState: DBPollerState = 'running';
  private lastOverlapAt = 0;
  private lastReconcileAt = 0;
  private reconcileRecovered = 0;

  constructor(
    intervalMs: number,
    batchSize: number,
    store: ReturnType<typeof getStore>,
    dbConfig: DBPollerDbConfig
  ) {
    this.intervalMs = intervalMs;
    this.batchSize = batchSize;
    this.store = store;
    this.dbConfig = dbConfig;
    this.pool = null;
  }

  start(): void {
    if (this.running) return;
    this.running = true;

    if (!this.dbConfig.user) {
      // `running` is already true here, so it cannot tell /health that polling
      // is off; this state can (OBS-04, audit H6).
      this.pollerState = 'disabled';
      logger.warn('DB poller skipped: DB_USER not configured');
      return;
    }

    // A store seeded before registrations_floor existed has none, so the first
    // 24 h reconcile would ingest the history the seed skipped on purpose.
    const cursor = this.store.getCursor('registrations');
    if (cursor && !this.store.getCursor('registrations_floor')) this.store.setCursor('registrations_floor', cursor);

    try {
      this.pool = mysql.createPool({
        host: this.dbConfig.host,
        port: this.dbConfig.port,
        database: this.dbConfig.database,
        user: this.dbConfig.user,
        password: this.dbConfig.password,
        waitForConnections: true,
        connectionLimit: 2,
      });
    } catch (err) {
      // This is the one failure the poller genuinely cannot retry out of, so
      // it is also the one branch besides stop() allowed to clear `running`
      // (D-05). It still only warns, matching the DB_USER-not-configured
      // branch immediately above: two adjacent "polling is disabled"
      // branches must not report at different severities.
      logger.warn('DB poller: MySQL pool could not be created, skipping. Check the DB_* settings.');
      this.running = false;
      this.pollerState = 'unavailable';
      return;
    }

    // OBS-04: the success stamp is NOT taken here. doPoll() catches every error
    // itself (its try/catch/finally), so the promise it returns never rejects:
    // this .then() runs even when the first cycle FAILED, and the .catch below
    // is dead code. A stamp placed in this callback would report a healthy
    // poller at the exact moment MySQL is down. The stamp lives inside doPoll(),
    // at the two points where a cycle actually completes.
    this.doPoll()
      .then(() => {
        logger.info(`DB poller connected: ${this.dbConfig.host}:${this.dbConfig.port}/${this.dbConfig.database}`);
        this.timer = setInterval(() => this.doPoll(), this.intervalMs);
      })
      .catch((err: Error) => {
        // D-05: a first-cycle failure retries on the next cycle; it must not
        // stop the service or permanently disable polling. The interval is
        // scheduled unconditionally and `running` is left untouched here.
        const message = err instanceof Error ? err.message : String(err);
        logger.warn(`DB poller initial cycle failed, will retry every ${this.intervalMs}ms: ${message}`);
        this.timer = setInterval(() => this.doPoll(), this.intervalMs);
      });
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.pool?.end) {
      this.pool.end().catch(() => {});
    }
  }

  /**
   * Snapshot for /health. A fresh literal of exactly four scalar keys every
   * call: no err.message (mysql2 messages can carry the host and user), no
   * dbConfig field, and no reference to anything mutable inside the poller.
   */
  getStatus(): DBPollerStatus {
    return {
      state: this.pollerState,
      lastSuccessAt: this.lastSuccessAt,
      consecutiveFailures: this.consecutiveFailures,
      intervalMs: this.intervalMs,
      reconcileRecovered: this.reconcileRecovered,
      viewMissingColumns: this.viewMissingColumns,
    };
  }

  private recordPollOk(): void {
    this.lastSuccessAt = Date.now();
    this.consecutiveFailures = 0;
    this.viewMissingColumns = false;
  }

  private async doPoll(): Promise<void> {
    // setInterval does not wait for the previous cycle: a hung connection or
    // query would otherwise stack a new cycle every tick until the pool drains.
    if (!this.running || !this.pool || this.polling) return;
    this.polling = true;
    let conn: PoolConnection | undefined;
    try {
      conn = await this.pool.getConnection();
      const cursor = this.store.getCursor('registrations');
      const lastAt = cursor ?? '1970-01-01T00:00:00.000Z';

      const [rows] = await conn.query(
        {
          sql: 'SELECT id, name, email, phone, mode, registered_at, ets_event_id, ets_event_code FROM registrations WHERE registered_at > ? ORDER BY registered_at ASC LIMIT ?',
          timeout: 10_000,
        },
        [lastAt, this.batchSize]
      );

      const records = rows as SourceRow[];
      this.ingestRows(records);

      // The cursor moves only here, AFTER the loop: it is the second half of
      // "exactly once". If ingestRegistration() throws, control jumps to the
      // catch below, setCursor() never runs, and this row is read again next
      // cycle - and because the transaction rolled back, isProcessed() is
      // false for it, so it is ingested then. Do not advance the cursor
      // earlier "to make progress": that would let a failed row be skipped.
      const lastRow = records.at(-1);
      if (lastRow) {
        this.store.setCursor('registrations', lastRow.registered_at);
      }

      // After the forward ingest and in its own try: a slow or failing re-read
      // must never stop the cursor from advancing (it once stalled the poller).
      if (cursor) {
        try {
          await this.rereadUnderCursor(conn, cursor);
        } catch (err) {
          logger.warn(`DB poller re-read under the cursor failed, will retry on its schedule: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      // Stamped on every completed cycle, rows or none: no new rows is the
      // NORMAL outcome outside event hours and must not read as degraded.
      this.recordPollOk();
    } catch (err) {
      // A failed cycle is counted and never stamped as a success.
      this.consecutiveFailures += 1;
      this.viewMissingColumns = (err as { code?: unknown } | null)?.code === 'ER_BAD_FIELD_ERROR';
      // D-05: warn and retry on the next scheduled cycle; never crash the
      // process. Only err.message is logged — never the caught error object,
      // this.dbConfig, or a connection string — so credentials never reach
      // the log file (T-01-18).
      const message = err instanceof Error ? err.message : String(err);
      logger.warn(`DB poller cycle failed: ${message}`);
    } finally {
      conn?.release();
      this.polling = false;
    }
  }

  /**
   * D4: the cursor query reads only `> cursor`, so a row that becomes visible
   * late under the cursor (ticket turned valid after check-in, or a same-instant
   * row cut by LIMIT) used to be skipped for good. Once a minute the 10 minutes
   * under the cursor are read again (isProcessed dedupes; the cursor is never
   * moved here), and once an hour the 24 h under the cursor are read and every
   * row missing from processed_id is ingested the same way. Anything that
   * hourly pass recovers is a row the overlap missed, so it is logged at error
   * and counted for /health. Neither window reaches below the
   * `registrations_floor` that seedRegistrationsCursor writes: history the seed
   * skipped on purpose must stay skipped.
   */
  private async rereadUnderCursor(conn: PoolConnection, cursor: string): Promise<void> {
    const now = Date.now();
    const floor = this.store.getCursor('registrations_floor') ?? '';
    const readUnder = async (deltaMs: number): Promise<SourceRow[]> => {
      const shifted = shiftSourceTime(cursor, -deltaMs);
      const [rows] = await conn.query(
        {
          sql: 'SELECT id, name, email, phone, mode, registered_at, ets_event_id, ets_event_code FROM registrations WHERE registered_at > ? AND registered_at <= ? ORDER BY registered_at ASC',
          timeout: 10_000,
        },
        [floor > shifted ? floor : shifted, cursor]
      );
      return rows as SourceRow[];
    };
    // Each stamp is taken BEFORE its query, so a failing query waits for its
    // next slot instead of re-running (a 24 h scan) every 3 s.
    if (now - this.lastOverlapAt >= OVERLAP_EVERY_MS) {
      this.lastOverlapAt = now;
      this.ingestRows(await readUnder(OVERLAP_MS), true);
    }
    if (now - this.lastReconcileAt >= RECONCILE_EVERY_MS) {
      this.lastReconcileAt = now;
      const missing = (await readUnder(RECONCILE_WINDOW_MS)).filter((r) => r.id && r.name && !this.store.isProcessed(r.id));
      this.ingestRows(missing);
      this.reconcileRecovered = missing.length;
      if (missing.length > 0) {
        logger.error(
          `DB poller reconciliation recovered ${missing.length} source row(s) the overlap re-read missed: ${missing.slice(0, 20).map((r) => r.id).join(', ')}`
        );
      }
    }
  }

  /** `reread`: the overlap pass, where rows already ingested are the norm, not news. */
  private ingestRows(records: SourceRow[], reread = false): void {
    for (const row of records) {
      if (!row.id || !row.name) {
        logger.warn(`DB poller skipped malformed source row: id=${row.id ?? '(missing)'} name=${row.name ? 'present' : '(missing)'}`);
        continue;
      }
      if (this.store.isProcessed(row.id)) {
        if (!reread) logger.info(`DB poller reconciled ${row.id}: already ingested via mirror webhook, skipping`);
        continue;
      }
      // STO-03 (audit H2): registration + processed_id + queue_job are one
      // transaction, so a throw here leaves none of the three. Before this,
      // dying between markProcessed() and the queue_job INSERT left a
      // processed_id that made the isProcessed() check above skip this guest
      // on every later poll, silently, forever.
      this.store.ingestRegistration({
        id: row.id,
        name: row.name,
        email: row.email,
        phone: row.phone ?? '',
        mode: row.mode,
        registered_at: row.registered_at ?? new Date().toISOString(),
        ets_event_id: row.ets_event_id ?? null,
        ets_event_code: row.ets_event_code ?? null,
        queued_at: Date.now(),
      }, { etsEventCode: row.ets_event_code ?? null });
      logger.info(`DB poller ingested ${row.id}`);
    }
  }
}
