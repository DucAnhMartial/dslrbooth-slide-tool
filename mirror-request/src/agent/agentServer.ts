import { WebSocket, WebSocketServer } from 'ws';
import http from 'http';
import { timingSafeEqual } from 'crypto';
import { getConfig } from '../config';
import logger from '../logging/logger';
import type { LocalStore } from '../state/localStore';

const HEARTBEAT_INTERVAL = 15_000;

/**
 * How often the replay table is purged while the process is running. The
 * architecture audit (M3) suggested "every hour"; this is a trade-off, not a
 * measurement. It cannot be calibrated from data because `agent_event_replay`
 * did not yet exist in the production DB when this was written (measured
 * 2026-10-04), so there was no real growth rate to size it against.
 */
const REPLAY_PURGE_INTERVAL_MS = 60 * 60 * 1000;

/**
 * How old an `agent_event_replay` marker must be before it is purged. The
 * constraint is the reason, not the value: the Agent's outbox
 * (`dslrbooth-agent/src/outbox.ts` MAX_AGE_MS) keeps and RESENDS unacked events
 * up to 24 hours old. If the server dropped a marker sooner than that, an old
 * event would be applied a second time. So this window must always stay larger
 * than 24 hours; lowering it is a safety bug, not a performance choice (D-10).
 */
const REPLAY_RETENTION_MS = 48 * 60 * 60 * 1000;

type AgentAckHandler = (jobId: string, ok: boolean, errorMessage?: string) => void;
/**
 * `meta` is the FOURTH argument, optional and last, so every existing
 * `registerEventHandler` callback is unchanged and an Agent built before
 * AGT-09 (which sends no `timestamp`, or sends one nobody reads) keeps its
 * behaviour — the server-first, backward-compatible half of D-01.
 * `meta.timestamp` is the BOOTH clock (`Date.now()` on the Agent machine), not
 * the server's, and is untrusted wire data like every other frame field.
 */
type AgentEventHandler = (
  eventType: string,
  jobId?: string,
  payload?: Record<string, unknown>,
  meta?: { timestamp?: number },
  // false = declined (a frame for a job this booth's queues do not own): not marked seen, not event_acked.
) => void | boolean;
/**
 * Answers "what configuration should this booth be running?" — and takes no
 * arguments, deliberately (D-17, T-08-19). The inbound `config_request` is a
 * REQUEST: the Agent asks, the service answers from `agent_config`, and there
 * is structurally nothing off the wire this handler could read even if a
 * future edit wanted to. Returning `undefined` means "no source wired", which
 * sends nothing rather than sending an empty configuration the Agent would
 * dutifully apply.
 */
type AgentConfigRequestHandler = () => Record<string, unknown> | undefined;

type AgentConn = { ws: WebSocket; id: string; lastHeartbeat: number; online: boolean };
type SendCommandPayload = { type: string; action: string; jobId: string; mode?: string };

/** One booth's view of the Agent link: its connection and its handlers, nothing of any other booth. */
export interface AgentChannel {
  sendCommand(payload: SendCommandPayload, onWriteFailed?: (err: Error) => void): boolean;
  sendEvent(payload: { type: string; data?: unknown }): boolean;
  isAgentOnline(): boolean;
  registerAckHandler(fn: AgentAckHandler): void;
  registerEventHandler(fn: AgentEventHandler): void;
  registerDisconnectHandler(fn: () => void): void;
  registerConfigRequestHandler(fn: AgentConfigRequestHandler): void;
  /** Drops the ack/event/disconnect handlers (not the config one); events are then left unacked for replay. */
  clearHandlers(): void;
  /** Closes the live connection now (e.g. 4001 after its code was rotated), as a heartbeat timeout would. */
  disconnect(code?: number): void;
}

class BoothChannel implements AgentChannel {
  conn: AgentConn | null = null;
  // null = no running queue takes this booth's frames.
  ackHandler: AgentAckHandler | null = null;
  eventHandler: AgentEventHandler | null = null;
  disconnectHandler: (() => void) | null = null;
  configRequestHandler: AgentConfigRequestHandler = () => undefined;
  /** One "nobody takes these frames" warning per unhandled stretch, not one per frame. */
  unhandledWarned = false;

  registerAckHandler(fn: AgentAckHandler): void { this.ackHandler = fn; this.unhandledWarned = false; }
  registerEventHandler(fn: AgentEventHandler): void { this.eventHandler = fn; this.unhandledWarned = false; }
  registerDisconnectHandler(fn: () => void): void { this.disconnectHandler = fn; }
  registerConfigRequestHandler(fn: AgentConfigRequestHandler): void { this.configRequestHandler = fn; }
  clearHandlers(): void {
    this.ackHandler = null;
    this.eventHandler = null;
    this.disconnectHandler = null;
  }

  isAgentOnline(): boolean {
    return this.conn !== null && this.conn.online;
  }

  disconnect(code = 1000): void {
    const conn = this.conn;
    if (!conn) return;
    // Freed now, not on the close handshake: otherwise its fresh heartbeat
    // keeps refusing the Agent that should take the booth (4009).
    this.conn = null;
    logger.warn(`Agent WS: ${conn.id} disconnected by the server (code ${code})`);
    try { conn.ws.close(code, 'disconnected by server'); } catch { /* ignore */ }
    this.disconnectHandler?.();
  }

  /**
   * AGT-10: `onWriteFailed` is how a socket write error that happens AFTER this
   * method has returned reaches the queue. Three measured facts (ws 8.21.1,
   * 18-RESEARCH finding 4) decide the shape:
   *   - the ws.send callback NEVER runs synchronously, not even on the error
   *     path, so it cannot change the boolean returned below — a failure is
   *     reported late or not at all;
   *   - after socket.destroy() readyState is still OPEN when send() is called,
   *     so the readyState check above does not catch that case;
   *   - bufferedAmount right after a normal send is 0, so a "warn when
   *     bufferedAmount > 0" version would almost never fire.
   * Out of scope here: a TCP half-open peer. The kernel accepts the bytes, no
   * callback fires, and the 30-second heartbeat watchdog still owns that case.
   *
   * WR-03 (18-08): the callback runs a tick later, outside any caller's stack,
   * and the real handler (QueueService.onCommandWriteFailed) writes SQLite via
   * requeueNoRetry inside it. A throw there reaches index.ts's uncaughtException
   * handler, which restarts the whole service (K14); the try/catch below keeps
   * one bad write from doing that. It does
   * NOT swallow silently: it logs one error line carrying the jobId so the
   * incident stays traceable. The line deliberately omits the command payload
   * and the raw socket error.
   */
  sendCommand(payload: SendCommandPayload, onWriteFailed?: (err: Error) => void): boolean {
    if (!this.conn || this.conn.ws.readyState !== WebSocket.OPEN) {
      logger.warn('Agent WS: cannot send command — no connection');
      return false;
    }
    this.conn.ws.send(JSON.stringify(payload), (err) => {
      if (!err) return;
      try {
        onWriteFailed?.(err);
      } catch (handlerErr) {
        const reason = handlerErr instanceof Error ? handlerErr.message : String(handlerErr);
        logger.error(`Agent WS: write-failure handler threw for job ${payload.jobId}: ${reason}`);
      }
    });
    return true;
  }

  sendEvent(payload: { type: string; data?: unknown }): boolean {
    if (!this.conn || this.conn.ws.readyState !== WebSocket.OPEN) return false;
    this.conn.ws.send(JSON.stringify(payload));
    return true;
  }
}

const DEFAULT_BOOTH = 'default';

export class AgentServer implements AgentChannel {
  private wss: WebSocketServer | null = null;
  private channels = new Map<string, BoothChannel>();
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private replayPurgeTimer: NodeJS.Timeout | null = null;
  private config = getConfig();
  private connSeq = 0;
  // Global across booths on purpose: /health reports "some Agent was refused", whichever booth.
  private refused: { count: number; lastAt: number | null } = { count: 0, lastAt: null };
  private heartbeatIntervalMs: number;
  private heartbeatTimeoutMs: number;
  private replayPurgeIntervalMs: number;
  private replayRetentionMs: number;

  private resolveBooth: (token: string) => string | undefined;
  private onBoothSeen: (boothId: string, now: number) => void;

  constructor(opts: {
    heartbeatIntervalMs?: number;
    heartbeatTimeoutMs?: number;
    replayPurgeIntervalMs?: number;
    replayRetentionMs?: number;
    store?: LocalStore;
    /** Maps a presented bearer token to its boothId; undefined refuses. Default: AGENT_WS_TOKEN -> 'default'. */
    resolveBooth?: (token: string) => string | undefined;
    /** Called when a booth's Agent connects or sends any frame (last-seen bookkeeping). */
    onBoothSeen?: (boothId: string, now: number) => void;
  } = {}) {
    this.resolveBooth = opts.resolveBooth ?? ((token) => (this.isConfiguredToken(token) ? DEFAULT_BOOTH : undefined));
    this.onBoothSeen = opts.onBoothSeen ?? (() => {});
    this.heartbeatIntervalMs = opts.heartbeatIntervalMs ?? HEARTBEAT_INTERVAL;
    this.heartbeatTimeoutMs = opts.heartbeatTimeoutMs ?? this.config.HEARTBEAT_TIMEOUT_MS;
    this.replayPurgeIntervalMs = opts.replayPurgeIntervalMs ?? REPLAY_PURGE_INTERVAL_MS;
    this.replayRetentionMs = opts.replayRetentionMs ?? REPLAY_RETENTION_MS;
    this.store = opts.store;
    this.store?.purgeAgentEventReplay();
  }

  private store: LocalStore | undefined;

  /** The channel for one booth; the same object for the same boothId, whether or not its Agent is connected. */
  channel(boothId: string): AgentChannel {
    return this.boothChannel(boothId);
  }

  private boothChannel(boothId: string): BoothChannel {
    let ch = this.channels.get(boothId);
    if (!ch) {
      ch = new BoothChannel();
      this.channels.set(boothId, ch);
    }
    return ch;
  }

  // The single-booth API: everything below delegates to the 'default' booth.
  registerAckHandler(fn: AgentAckHandler): void { this.boothChannel(DEFAULT_BOOTH).registerAckHandler(fn); }
  registerEventHandler(fn: AgentEventHandler): void { this.boothChannel(DEFAULT_BOOTH).registerEventHandler(fn); }
  registerDisconnectHandler(fn: () => void): void { this.boothChannel(DEFAULT_BOOTH).registerDisconnectHandler(fn); }
  registerConfigRequestHandler(fn: AgentConfigRequestHandler): void { this.boothChannel(DEFAULT_BOOTH).registerConfigRequestHandler(fn); }
  clearHandlers(): void { this.boothChannel(DEFAULT_BOOTH).clearHandlers(); }
  disconnect(code?: number): void { this.boothChannel(DEFAULT_BOOTH).disconnect(code); }

  /**
   * The default booth resolver: compares the bearer token (already stripped
   * of `Bearer `) against the configured `AGENT_WS_TOKEN`, reproducing the shape of `webhookAuth.ts`'s
   * `verifySignature()` (Phase 1's precedent). `timingSafeEqual` throws
   * `ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH` on a length mismatch rather than
   * returning false, so the explicit length guard below is required — without
   * it a wrong-length header would surface as an uncaught exception instead
   * of a clean rejection. The whole body is wrapped in try/catch for the same
   * reason a malformed header must never crash the upgrade path. Returns a
   * bare boolean and logs nothing: the presented and configured credentials
   * must never appear in a message, an error, or a thrown value (D-08).
   */
  private isConfiguredToken(token: string): boolean {
    try {
      const received = Buffer.from(token, 'utf8');
      const expected = Buffer.from(this.config.AGENT_WS_TOKEN, 'utf8');
      // AGENT_WS_TOKEN is optional now: unset must never let an empty bearer in.
      if (expected.length === 0) return false;
      if (received.length !== expected.length) return false;
      return timingSafeEqual(received, expected);
    } catch {
      return false;
    }
  }

  start(httpServer: http.Server): void {
    this.wss = new WebSocketServer({
      noServer: true,
      perMessageDeflate: false,
    });

    httpServer.on('upgrade', (req, socket, head) => {
      const pathname = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`).pathname;
      if (pathname !== '/agent' || !this.wss) return;

      const authHeader = req.headers.authorization ?? '';
      const PREFIX = 'Bearer ';
      let boothId: string | undefined;
      try {
        boothId = authHeader.startsWith(PREFIX) ? this.resolveBooth(authHeader.slice(PREFIX.length)) : undefined;
      } catch {
        boothId = undefined; // a resolver failure must refuse, never crash the upgrade path
      }
      if (boothId === undefined) {
        logger.warn('Agent WS rejected: invalid or missing Authorization header');
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.wss?.emit('connection', ws, req, boothId);
      });
    });

    this.wss.on('connection', (ws: WebSocket, _req: http.IncomingMessage, boothId: string) => {
      const ch = this.boothChannel(boothId);
      const where = boothId === DEFAULT_BOOTH ? '' : ` (booth ${boothId})`;
      // WINDOWS ledger item 5: mask()'s phone pattern (`PHONE_RE`,
      // src/logging/logger.ts:8) matches any run of 7+ adjacent digits, and
      // the raw id below embeds a 13-digit epoch timestamp — every id used
      // to get partially asterisked in the logs, degrading the displaced-
      // Agent diagnostic OPS-RUNBOOK §7 depends on. The fix is applied here,
      // at the mint, not by loosening PHONE_RE: under-masking a real phone
      // number is a strictly worse failure than over-masking an id, so the
      // masking regexes stay exactly as Phase 1 (01-05) locked them. The
      // guarantee this produces is structural — no two digits are ever
      // adjacent in the id — not "the id is short enough", so it holds
      // regardless of how large the timestamp or the sequence number grows.
      // Same technique test/logging-mask.test.ts:87-89 already uses for
      // synthetic test ids (safeId()), promoted from the test file into
      // production. OPS-RUNBOOK.md §7 describes the old id format and needs
      // updating for this change — done by plan 05-05.
      const id = `agent-${Date.now()}-${++this.connSeq}`.replace(/(\d)(?=\d)/g, '$1x');
      if (ch.conn && Date.now() - ch.conn.lastHeartbeat <= this.heartbeatTimeoutMs) {
        // K6: the live Agent is still answering, so this is a second booth on
        // the same token (or a reconnect racing a half-open socket, which the
        // watchdog frees within heartbeatTimeoutMs). Last-wins made two Agents
        // kick each other forever and pour both booths into one booth_state.
        this.refused = { count: this.refused.count + 1, lastAt: Date.now() };
        logger.warn(`Agent WS refused: ${id} while ${ch.conn.id} is live (heartbeat fresh)${where}; a second Agent shares this booth's token?`);
        ws.close(4009, 'another agent is connected');
        return;
      }
      if (ch.conn) {
        const displacedId = ch.conn.id;
        logger.warn(`Agent WS replaced: ${displacedId} displaced by ${id}`);
        try { ch.conn.ws.close(); } catch { /* ignore */ }
      }
      ch.conn = { ws, id, lastHeartbeat: Date.now(), online: true };
      logger.info(`Agent connected: ${id}${where}`);
      this.seen(boothId);

      ws.on('message', (raw) => {
        if (ch.conn) ch.conn.lastHeartbeat = Date.now();
        this.seen(boothId);
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(raw.toString());
        } catch {
          logger.warn('Agent WS: invalid JSON');
          return;
        }
        const type = msg.type as string;
        const ackHandler = ch.ackHandler;
        const eventHandler = ch.eventHandler;
        if ((type === 'ack' && !ackHandler) || (type === 'event' && !eventHandler)) {
          // No queue runs for this booth (not attached to an event, or between
          // runtimes). No event_ack and no seen-marker: the event stays in the
          // Agent's outbox and is replayed once a queue takes this booth.
          if (!ch.unhandledWarned) {
            ch.unhandledWarned = true;
            logger.warn(`Agent WS: no queue takes this booth's frames; ${type} left unprocessed${where}`);
          }
          return;
        }
        if (type === 'ack' && ackHandler) {
          ackHandler(
            String(msg.jobId ?? ''),
            Boolean(msg.ok),
            typeof msg.errorMessage === 'string' ? msg.errorMessage : undefined
          );
        } else if (type === 'event' && eventHandler) {
          const eventId = typeof msg.event_id === 'string' ? msg.event_id : undefined;
          if (eventId && this.store?.hasSeenAgentEvent(eventId)) {
            ws.send(JSON.stringify({ type: 'event_ack', event_id: eventId }));
            logger.debug(`Agent WS: duplicate event ignored (${eventId})`);
            return;
          }
          let handled = true;
          const apply = (): void => {
            handled = eventHandler(
              String(msg.event ?? ''),
              typeof msg.jobId === 'string' ? msg.jobId : undefined,
              msg.payload as Record<string, unknown> | undefined,
              { timestamp: typeof msg.timestamp === 'number' ? msg.timestamp : undefined },
            ) !== false;
            if (handled && eventId && this.store && !this.store.markAgentEventSeen(eventId)) {
              logger.debug(`Agent WS: duplicate event ignored (${eventId})`);
            }
          };
          try {
            // Handler DB writes and the seen-marker commit together: a throw in
            // either rolls both back, so the Agent's replay applies it once.
            // Only SQLite rolls back — timers, in-memory maps and broadcasts
            // the handler already started stay as they are.
            if (eventId && this.store) this.store.inTransaction(apply);
            else apply();
            if (eventId && handled) ws.send(JSON.stringify({ type: 'event_ack', event_id: eventId }));
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            logger.error(`Agent WS: event application failed (${eventId ?? 'legacy'}): ${message}`);
          }
        } else if (type === 'config_request') {
          // D-17's pull, and its one-way property. `msg` is not read below —
          // not its `data`, not any field riding beside it — so a booth that
          // asks cannot also tell (T-08-19). An Agent built before this phase
          // never sends this type and is unaffected; the branch is strictly
          // additive to AGT-01..05.
          const data = ch.configRequestHandler();
          if (data === undefined) {
            logger.warn('Agent WS: config_request received but no configuration source is registered');
          } else {
            ch.sendEvent({ type: 'config', data });
          }
        } else if (type === 'heartbeat') {
          // heartbeat acknowledged, timestamp already updated above
        } else {
          logger.warn(`Agent WS: unknown message type "${type}"`);
        }
      });

      ws.on('close', () => {
        if (ch.conn?.id === id) {
          ch.conn = null;
          logger.info(`Agent disconnected${where}`);
          ch.disconnectHandler?.();
        }
      });

      ws.on('error', (err) => {
        logger.warn(`Agent WS error: ${err.message}`);
      });
    });

    this.startHeartbeatWatchdog();
    this.startReplayPurgeTimer();
    logger.info('AgentServer started at /agent');
  }

  stop(): void {
    this.stopHeartbeatWatchdog();
    this.stopReplayPurgeTimer();
    // wss.close() leaves established sockets open in noServer mode, which
    // would keep server.close() waiting and let a late message hit a closed store.
    for (const ch of this.channels.values()) {
      ch.conn?.ws.terminate();
      ch.conn = null;
    }
    this.wss?.close();
    this.wss = null;
  }

  isAgentOnline(): boolean {
    return this.boothChannel(DEFAULT_BOOTH).isAgentOnline();
  }

  /** K6: connections refused because a live Agent held the slot (for /health). */
  getRefusedConnections(): { count: number; lastAt: number | null } {
    return { ...this.refused };
  }

  getAgentStatus(): { online: boolean; lastHeartbeat: number | null } {
    const conn = this.boothChannel(DEFAULT_BOOTH).conn;
    if (!conn) return { online: false, lastHeartbeat: null };
    return { online: conn.online, lastHeartbeat: conn.lastHeartbeat };
  }

  sendCommand(payload: SendCommandPayload, onWriteFailed?: (err: Error) => void): boolean {
    return this.boothChannel(DEFAULT_BOOTH).sendCommand(payload, onWriteFailed);
  }

  sendEvent(payload: { type: string; data?: unknown }): boolean {
    return this.boothChannel(DEFAULT_BOOTH).sendEvent(payload);
  }

  private seen(boothId: string): void {
    try {
      this.onBoothSeen(boothId, Date.now());
    } catch (err) {
      logger.warn(`Agent WS: booth last-seen update failed: ${(err as Error).message}`);
    }
  }

  private startHeartbeatWatchdog(): void {
    this.stopHeartbeatWatchdog();
    this.heartbeatTimer = setInterval(() => {
      for (const [boothId, ch] of this.channels) {
        if (!ch.conn) continue;
        const elapsed = Date.now() - ch.conn.lastHeartbeat;
        if (elapsed <= this.heartbeatTimeoutMs) continue;
        const where = boothId === DEFAULT_BOOTH ? '' : ` (booth ${boothId})`;
        logger.warn(`Agent heartbeat timeout (${elapsed}ms > ${this.heartbeatTimeoutMs}ms)${where}`);
        ch.conn.online = false;
        try { ch.conn.ws.close(4002, 'heartbeat timeout'); } catch { /* ignore */ }
        ch.conn = null;
        ch.disconnectHandler?.();
      }
    }, this.heartbeatIntervalMs);
  }

  private stopHeartbeatWatchdog(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  /**
   * Periodic purge of `agent_event_replay` (STO-06 / audit M3). The constructor
   * still purges once at boot; this keeps a long-running process from only ever
   * growing the table. Same lifecycle as the heartbeat watchdog: started in
   * start(), stopped in stop(), never two timers at once.
   */
  private startReplayPurgeTimer(): void {
    this.stopReplayPurgeTimer();
    this.replayPurgeTimer = setInterval(() => {
      try {
        const removed = this.store?.purgeAgentEventReplay(Date.now() - this.replayRetentionMs) ?? 0;
        // Count and window only: an event_id maps back to one guest's session.
        if (removed > 0) {
          logger.info(`agent_event_replay purged ${removed} row(s) older than ${this.replayRetentionMs}ms`);
        }
      } catch (err) {
        // A SQLite error inside an uncaught timer would take the process down;
        // a bloated replay table is a far smaller problem than a dead service.
        logger.warn(`agent_event_replay purge failed: ${(err as Error).message}`);
      }
    }, this.replayPurgeIntervalMs);
    // A forgotten timer must never keep the process (or vitest) alive.
    this.replayPurgeTimer.unref();
  }

  private stopReplayPurgeTimer(): void {
    if (this.replayPurgeTimer) clearInterval(this.replayPurgeTimer);
    this.replayPurgeTimer = null;
  }
}
