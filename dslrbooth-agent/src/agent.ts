import { DslrBoothClient } from './dslrbooth/client'
import { WsConnection } from './websocket/connection'
import { createTriggerServer } from './triggers/server'
import { closeDisplayWindow, openDisplayWindow } from './display/launcher'
import { LiveConfig } from './liveConfig'
import { createServiceMessageHandler, requestConfig } from './agentMessages'
import { createCommandHandler, type CommandMessage } from './commands'
import { probeTcp } from './health/reachability'
import type { Config } from './config'
import type { Logger } from './logging/logger'
import path from 'path'
import { randomUUID } from 'crypto'
import { EventOutbox, type OutboxEvent } from './outbox'

const REPLAY_INTERVAL_MS = 60_000

/**
 * The snapshot a window can draw and an IPC channel can carry (plan 10-01,
 * Task 3, SC-3 groundwork). Assembled field by field from state the factory
 * owns — never spread from `config` or `live` — so there is no object spread
 * that could carry the WS token or the dslrBooth password along with it.
 */
export interface AgentStatus {
  running: boolean
  socketState: 'connected' | 'disconnected'
  /** The bound trigger port, or null while stopped. */
  triggerPort: number | null
  dslrBoothReachable: 'unknown' | 'reachable' | 'unreachable'
  /** Timestamp of the most recent trigger event forwarded to the service, or null. */
  lastEventAt: number | null
  /** Timestamp of the most recent successful start(), or null. */
  startedAt: number | null
  lastError: string | null
}

export interface AgentOptions {
  /** Defaults to 10 seconds. Injectable so a test can drive the probe directly. */
  reachabilityIntervalMs?: number
  /** Defaults to `probeTcp`. Injectable so a test does not have to open real sockets. */
  reachabilityProbe?: (port: number) => Promise<boolean>
}

/**
 * The relay's explicit lifecycle (plan 10-01, D10-01, 10-RESEARCH Pattern 1).
 *
 * `createAgent()` builds every collaborator but binds nothing and dials
 * nothing: the trigger port and the WebSocket connection only come into
 * existence inside `start()`. This is the whole reason a desktop shell can
 * host this core safely — a naive port of `index.ts`'s wiring order into a
 * factory would bind `:3001` the instant the shell booted, before an
 * operator had configured or clicked anything (10-RESEARCH Pitfall 4).
 *
 * `start()`/`stop()` are idempotent and safe to call in any order, including
 * before the other has ever run, because plan 10-02's IPC layer and a
 * confused operator clicking a button twice are both real callers.
 */
export interface AgentHandle {
  readonly live: LiveConfig
  start(): Promise<void>
  stop(): Promise<void>
  isRunning(): boolean
  /** The most recent `start()` failure, or null once a start has succeeded. */
  getLastError(): string | null
  /** The snapshot a window can draw. Never contains the WS token or the dslrBooth password. */
  getStatus(): AgentStatus
  /** Registers a subscriber called on every status change. Returns an unsubscribe function. */
  onStatus(cb: (status: AgentStatus) => void): () => void
}

export function createAgent(config: Config, logger: Logger, options: AgentOptions = {}): AgentHandle {
  const reachabilityIntervalMs = options.reachabilityIntervalMs ?? 10_000
  const reachabilityProbe = options.reachabilityProbe ?? probeTcp
  const dslrBooth = new DslrBoothClient(config.dslrBoothApiPort, config.dslrBoothPassword)
  const outbox = new EventOutbox(path.join(config.logDir, 'event-outbox.jsonl'), logger)

  // The four remotely-tunable values (UI-02, D-16), seeded from boot config so
  // an Agent that never hears from the CMS behaves exactly as it did before
  // this phase. Updated in memory only (D-17).
  const live = new LiveConfig(config, logger, {
    onCredentialsChange: (port, password) => dslrBooth.updateCredentials(port, password),
  })

  const ws = new WsConnection(
    {
      url: config.extensionServiceWsUrl,
      token: config.extensionServiceWsToken,
      reconnectBaseDelayMs: 2000,
      reconnectMaxDelayMs: 30000,
      heartbeatIntervalMs: 15000,
    },
    logger,
  )

  // Held as a mutable reference, null while stopped. Display patches and the
  // event-forwarding callback read THROUGH this variable rather than closing
  // over a captured value, so a patch arriving while stopped is dropped
  // instead of thrown, and a patch arriving after a restart reaches the NEW
  // server rather than a stale reference to the old one.
  let triggerServer: ReturnType<typeof createTriggerServer> | null = null
  let activeJobId: string | undefined
  let running = false
  let lastError: string | null = null
  let starting: Promise<void> | null = null

  // Status state (Task 3, SC-3 groundwork). `getStatus()` assembles its
  // snapshot from exactly these fields, field by field — never from a spread
  // of `config` or `live`, so there is no path by which the WS token or the
  // dslrBooth password could ride along.
  let socketState: 'connected' | 'disconnected' = 'disconnected'
  // Bumped on every stop and socket status change; see CommandDeps.getConnectionGeneration.
  let connectionGeneration = 0
  let dslrBoothReachable: 'unknown' | 'reachable' | 'unreachable' = 'unknown'
  let lastEventAt: number | null = null
  // AGT-08: counts local `session_start` triggers. Relay bookkeeping for the
  // command handler, which compares two readings of it for equality; it is NOT
  // a field of AgentStatus and no window reads it.
  let localSessionGeneration = 0
  let startedAt: number | null = null
  let reachabilityTimer: ReturnType<typeof setInterval> | null = null
  const statusSubscribers: Array<(status: AgentStatus) => void> = []

  function getStatus(): AgentStatus {
    return {
      running,
      socketState,
      triggerPort: running ? config.triggerServerPort : null,
      dslrBoothReachable,
      lastEventAt,
      startedAt,
      lastError,
    }
  }

  // Wrapped the way `WsConnection`'s own `notifyStatus` already is: one bad
  // subscriber must not stop the others from being called and must not
  // propagate into any collaborator's callback loop.
  function notifyStatusSubscribers(): void {
    const snapshot = getStatus()
    for (const cb of statusSubscribers) {
      try { cb(snapshot) } catch {}
    }
  }

  async function runReachabilityProbe(): Promise<void> {
    // Read through the LIVE holder, not the boot config: dslrBoothApiPort is
    // one of the four CMS-tunable fields, and a captured boot value would
    // report reachability for a port nobody uses the moment it changed
    // (08-RESEARCH Pitfall 4, in a new place).
    const reachable = await reachabilityProbe(live.dslrBoothApiPort)
    const next = reachable ? 'reachable' : 'unreachable'
    if (next !== dslrBoothReachable) {
      dslrBoothReachable = next
      notifyStatusSubscribers()
    }
  }

  // `config`, `reload_config` and `announcement` — everything that does not
  // touch the dslrBooth Local API. See src/agentMessages.ts.
  const handleServiceMessage = createServiceMessageHandler({
    live,
    logger,
    send: (payload) => { ws.send(payload) },
    updateDisplay: (patch) => { triggerServer?.updateDisplay(patch) },
    openDisplay: () => openDisplayWindow(config.triggerServerPort, logger),
  })

  // The `command` branch — the dslrBooth Local API call site (AGT-02, AGT-03).
  // See src/commands.ts.
  const handleCommand = createCommandHandler({
    dslrBooth,
    logger,
    send: (payload) => { ws.send(payload) },
    updateDisplay: (patch) => { triggerServer?.updateDisplay(patch) },
    closeDisplay: () => closeDisplayWindow(logger),
    setActiveJobId: (jobId) => { activeJobId = jobId },
    getLocalSessionGeneration: () => localSessionGeneration,
    getConnectionGeneration: () => connectionGeneration,
    readyPollMs: config.readyPollMs ?? 2_000,
    readyRetryTotalMs: config.readyRetryTotalMs ?? 45_000,
  })

  let replayTimer: ReturnType<typeof setInterval> | null = null
  function replayPending(): void {
    for (const event of outbox.pending()) ws.send(event)
  }
  function stopReplayTimer(): void {
    if (replayTimer) clearInterval(replayTimer)
    replayTimer = null
  }

  // Registered once, at construction time. Registering a callback opens
  // nothing — the config-request round trip on connect must survive every
  // later restart, so it cannot be re-registered inside start().
  ws.onStatusChange((status) => {
    logger.info(`WebSocket status: ${status}`)
    socketState = status
    connectionGeneration += 1
    notifyStatusSubscribers()
    stopReplayTimer()
    if (status === 'connected') {
      requestConfig((payload) => { ws.send(payload) })
      replayPending()
      // A send lost on a socket that never closes would otherwise wait for the
      // next reconnect (audit D11); the server dedupes by event_id.
      replayTimer = setInterval(replayPending, REPLAY_INTERVAL_MS)
    }
  })

  ws.onMessage(async (msg) => {
    if (msg.type === 'event_ack' && typeof msg.event_id === 'string') {
      outbox.markAcked(msg.event_id)
      return
    }
    if (handleServiceMessage(msg)) return
    await handleCommand(msg as CommandMessage)
  })

  async function performStart(): Promise<void> {
    let startFailure: string | null = null

    const server = createTriggerServer(
      {
        port: config.triggerServerPort,
        onEvent: (eventType, params) => {
          lastEventAt = Date.now()
          // Incremented synchronously, BEFORE the AGT-11 filter below: a
          // `session_start` the service does not handle is still a local
          // session that has started, and a command in flight must see it.
          if (eventType === 'session_start') localSessionGeneration += 1
          if (eventType === 'session_end') {
            triggerServer?.updateDisplay({ phase: 'idle', guestName: null, endsAt: null })
          }
          // AGT-11: drop the trigger types the service said it does not handle,
          // BEFORE they reach the outbox, the wire and `agent_event_replay`.
          // `null` means no list has been received yet — forward everything, so
          // an Agent talking to an older service behaves exactly as before.
          // This sits AFTER the bookkeeping above on purpose: a filtered
          // `session_end` must still reset the display to idle, or the booth
          // screen hangs on "busy" after every session. Local diagnostics are
          // untouched — the trigger server already logged `Trigger received:`.
          const forwarded = live.getForwardedEventTypes()
          if (forwarded !== null && !forwarded.has(eventType)) {
            logger.debug(`Trigger ${eventType} not forwarded: the service does not handle it`)
            return
          }
          const photoUrl = params.photoUrl ?? params.photo_url ?? params.url
          const timestamp = Date.now()
          // AGT-06 (P12-EVENT-ID-RESTART): the id is a UUID, minted HERE, once.
          // It used to be `${timestamp}-${n}` with `n` restarting at 0 in every
          // createAgent(), so a restarted process whose first event landed in
          // the same millisecond as the previous process's first event produced
          // the SAME durable key. `agent_event_replay.event_id` is a PRIMARY
          // KEY on the server, which acked the new event and dropped it as a
          // duplicate -- lost silently, both sides believing it was done.
          //
          // UUID rather than epoch-plus-persisted-sequence (audit H5): nothing
          // has to be persisted and two processes cannot race. Minted here and
          // not at send time because `outbox.pending()` replays the STORED
          // object on reconnect; an id regenerated there would make the server
          // apply the same event a second time. Order is carried by `timestamp`
          // and by line position in the outbox file, never by this id.
          //
          // Log legibility: the server's `mask()` redacts any run of 7 or more
          // digits. The old id always lost 13 digits to it; a UUID loses part
          // of itself only about 15% of the time, so matching an id between
          // this outbox and the server log is easier but still not certain.
          // The database stores the unmasked value.
          const message: OutboxEvent = {
            type: 'event',
            event_id: randomUUID(),
            event: eventType,
            jobId: activeJobId,
            payload: { ...params, ...(photoUrl ? { photoUrl } : {}) },
            timestamp,
          }
          try {
            outbox.append(message)
          } catch (err) {
            // Disk full or a locked file: the event can't be made durable, but a
            // live socket can still deliver it — dropping it here would lose it outright.
            logger.error(`Event outbox append failed, sending ${eventType} without a durable copy: ${(err as Error).message}`)
          }
          ws.send(message)
        },
        onError: (err) => { startFailure = err.message },
      },
      logger,
    )
    triggerServer = server

    // Node emits EADDRINUSE asynchronously but within the same tick sequence
    // as the listen() call (well before any real I/O could occur) — a single
    // full turn of the event loop is enough for a bind failure to have
    // reached `onError` above. See 10-RESEARCH Pitfall 4 / key_links.
    await new Promise<void>((resolve) => { setImmediate(resolve) })

    if (startFailure) {
      lastError = startFailure
      await server.close()
      triggerServer = null
      running = false
      notifyStatusSubscribers()
      return
    }

    // Trigger server first, so a bind failure is known before a socket is
    // opened (T-10-02).
    lastError = null
    running = true
    startedAt = Date.now()
    ws.connect()

    // The probe runs only while the Agent is running: an immediate first
    // reading (so a subscriber does not wait a full interval for the first
    // answer) plus a recurring one on `reachabilityIntervalMs`, both stopped
    // in `stop()` — a stopped Agent leaves no timer behind.
    void runReachabilityProbe()
    reachabilityTimer = setInterval(() => { void runReachabilityProbe() }, reachabilityIntervalMs)

    notifyStatusSubscribers()
  }

  return {
    live,
    isRunning: () => running,
    getLastError: () => lastError,
    getStatus,
    onStatus(cb: (status: AgentStatus) => void): () => void {
      statusSubscribers.push(cb)
      return () => {
        const index = statusSubscribers.indexOf(cb)
        if (index !== -1) statusSubscribers.splice(index, 1)
      }
    },
    start(): Promise<void> {
      if (running) return Promise.resolve()
      if (starting) return starting
      starting = performStart().finally(() => { starting = null })
      return starting
    },
    async stop(): Promise<void> {
      if (starting) await starting
      if (!running && !triggerServer) return
      running = false
      if (reachabilityTimer) {
        clearInterval(reachabilityTimer)
        reachabilityTimer = null
      }
      dslrBoothReachable = 'unknown'
      stopReplayTimer()
      ws.disconnect()
      // `disconnect()` removes the socket's own listeners before closing it,
      // so the `close` event that would otherwise flip `socketState` through
      // `onStatusChange` never fires here — this is the one place that must
      // set it directly.
      socketState = 'disconnected'
      connectionGeneration += 1
      await closeDisplayWindow(logger)
      if (triggerServer) {
        await triggerServer.close()
        triggerServer = null
      }
      notifyStatusSubscribers()
    },
  }
}
