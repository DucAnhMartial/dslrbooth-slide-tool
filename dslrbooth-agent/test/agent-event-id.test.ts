import { afterEach, describe, expect, it, vi } from 'vitest'
import http from 'http'
import net from 'net'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { WebSocketServer, type WebSocket } from 'ws'
import type { Config } from '../src/config'
import type { Logger } from '../src/logging/logger'
import { createAgent } from '../src/agent'

// ---------------------------------------------------------------------------
// Plan 18-05 — AGT-06 (P12-EVENT-ID-RESTART): event_id is a UUID, minted ONCE.
//
// `event_id` used to be `${Date.now()}-${eventSequence++}` with the sequence
// starting at 0 in every createAgent(). A process that restarted and produced
// its first event in the same millisecond as the previous process's first event
// produced the SAME durable key. On the server `agent_event_replay.event_id` is
// a PRIMARY KEY, so the second event was acked and dropped as a duplicate: gone,
// silently, with both sides believing it was done.
//
// Everything below runs a REAL Agent against a REAL WebSocketServer and a REAL
// trigger HTTP request, and reads the REAL `event-outbox.jsonl` — the property
// is "the id on the wire is the id on disk, and it is unique across lifetimes",
// which a mock of `outbox.append` could only assert by restating the code.
//
// The clock is pinned with `mockReturnValue` — NEVER `mockReturnValueOnce`.
// `onEvent` calls Date.now() twice (`lastEventAt` and `timestamp`); pinning one
// call leaves the other on the real clock, and a test built that way goes green
// or red for a reason that has nothing to do with the property (17-04, D-05).
// See 18-05-MEASUREMENTS.md for the run that shows it.
// ---------------------------------------------------------------------------

const FIXED = 1_780_000_000_000
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function makeLogger(): Logger {
  return {
    info: () => {},
    warn: () => {},
    error: () => {},
    debug: () => {},
    level: 'info',
    transports: [],
  } as unknown as Logger
}

const closers: Array<() => Promise<void>> = []

afterEach(async () => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  while (closers.length) await closers.pop()?.()
})

/** A stand-in for the dslrBooth Local API. Nothing here calls it, but the Agent dials it on start. */
async function startBoothStub(): Promise<{ port: number }> {
  const server = http.createServer((_req, res) => {
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ IsSuccessful: true, ErrorMessage: '' }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing stub address')
  closers.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
  return { port: address.port }
}

async function getEphemeralPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      if (!address || typeof address === 'string') {
        reject(new Error('Missing ephemeral port address'))
        return
      }
      const port = address.port
      probe.close(() => resolve(port))
    })
  })
}

interface ServiceStub {
  url: string
  connectionCount(): number
  messages(): any[]
  /** Drops the live socket without a close handshake, as a network cut would. */
  dropConnection(): void
  waitForConnections(n: number, timeoutMs?: number): Promise<void>
  waitForMessage(predicate: (msg: any) => boolean, timeoutMs?: number): Promise<any>
  waitForCount(predicate: (msg: any) => boolean, n: number, timeoutMs?: number): Promise<any[]>
}

/**
 * A REAL WebSocketServer standing in for the Extension Service. It never sends
 * `event_ack`, so every event stays pending in the outbox — which is what makes
 * the replay case observable.
 */
async function startServiceStub(): Promise<ServiceStub> {
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await new Promise<void>((resolve, reject) => {
    wss.once('listening', () => resolve())
    wss.once('error', reject)
  })
  const address = wss.address()
  if (!address || typeof address === 'string') throw new Error('Missing service stub address')

  let connections = 0
  let activeSocket: WebSocket | null = null
  const received: any[] = []
  const waiters: Array<() => void> = []

  wss.on('connection', (socket: WebSocket) => {
    connections += 1
    activeSocket = socket
    for (const w of [...waiters]) w()
    socket.on('message', (data) => {
      let parsed: any
      try {
        parsed = JSON.parse(data.toString())
      } catch {
        return
      }
      received.push(parsed)
      for (const w of [...waiters]) w()
    })
  })

  closers.push(() => new Promise<void>((resolve) => {
    for (const client of wss.clients) client.terminate()
    wss.close(() => resolve())
  }))

  function waitFor<T>(read: () => T | undefined, what: string, timeoutMs: number): Promise<T> {
    const now = read()
    if (now !== undefined) return Promise.resolve(now)
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        const at = waiters.indexOf(check)
        if (at !== -1) waiters.splice(at, 1)
        reject(new Error(`timed out waiting for ${what}`))
      }, timeoutMs)
      function check(): void {
        const value = read()
        if (value === undefined) return
        clearTimeout(timer)
        const at = waiters.indexOf(check)
        if (at !== -1) waiters.splice(at, 1)
        resolve(value)
      }
      waiters.push(check)
    })
  }

  return {
    url: `ws://127.0.0.1:${address.port}`,
    connectionCount: () => connections,
    messages: () => received,
    dropConnection: () => { activeSocket?.terminate() },
    waitForConnections: (n, timeoutMs = 2000) =>
      waitFor(() => (connections >= n ? true : undefined), `${n} connection(s)`, timeoutMs).then(() => undefined),
    waitForMessage: (predicate, timeoutMs = 2000) =>
      waitFor(() => received.find(predicate), 'a matching message', timeoutMs),
    waitForCount: (predicate, n, timeoutMs = 2000) =>
      waitFor(() => {
        const hits = received.filter(predicate)
        return hits.length >= n ? hits : undefined
      }, `${n} matching message(s)`, timeoutMs),
  }
}

interface Lifetime {
  agent: ReturnType<typeof createAgent>
  service: ServiceStub
  logDir: string
  /** Fires a dslrBooth trigger at the Agent's real HTTP trigger server. */
  fire(eventType: string): Promise<void>
  /** Parsed `event` lines of the real outbox file. */
  outboxEvents(): any[]
  /** `event` frames that reached the service stub. */
  eventFrames(): any[]
}

/**
 * One Agent lifetime. Each gets its OWN logDir (the outbox is a file at
 * <logDir>/event-outbox.jsonl, so sharing one would share an outbox and make
 * every line count meaningless), its own service stub, booth stub and port.
 */
async function startLifetime(): Promise<Lifetime> {
  const boothStub = await startBoothStub()
  const service = await startServiceStub()
  const triggerPort = await getEphemeralPort()
  const logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-event-id-'))
  closers.push(async () => { fs.rmSync(logDir, { recursive: true, force: true }) })
  const config: Config = {
    extensionServiceWsUrl: service.url,
    extensionServiceWsToken: 'test-token',
    dslrBoothApiPort: boothStub.port,
    dslrBoothPassword: 'test-password',
    triggerServerPort: triggerPort,
    logLevel: 'info',
    logDir,
    autoOpenDisplay: false,
  }
  const agent = createAgent(config, makeLogger())
  closers.push(() => agent.stop())
  await agent.start()
  await service.waitForMessage((m) => m.type === 'config_request')

  const outboxFile = path.join(logDir, 'event-outbox.jsonl')
  return {
    agent,
    service,
    logDir,
    fire: async (eventType) => {
      const res = await fetch(`http://127.0.0.1:${triggerPort}/dslrbooth-event?event_type=${encodeURIComponent(eventType)}`)
      expect(res.status).toBe(200)
    },
    outboxEvents: () => {
      if (!fs.existsSync(outboxFile)) return []
      return fs.readFileSync(outboxFile, 'utf8')
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => JSON.parse(line))
        .filter((line) => line.type === 'event')
    },
    eventFrames: () => service.messages().filter((m) => m.type === 'event'),
  }
}

/** Pins the clock to ONE value for every caller. Never `mockReturnValueOnce`: onEvent reads it twice. */
function pinClock(): void {
  vi.spyOn(Date, 'now').mockReturnValue(FIXED)
}

/** Runs one whole lifetime to its first forwarded event and returns that event's frame. */
async function firstEventOfALifetime(eventType: string): Promise<{ frame: any; lifetime: Lifetime }> {
  const lifetime = await startLifetime()
  await lifetime.fire(eventType)
  const frame = await lifetime.service.waitForMessage((m) => m.type === 'event')
  return { frame, lifetime }
}

describe('AGT-06 — event_id is minted once, as a UUID, and is unique across Agent lifetimes', () => {
  it('Test 1 (tracer): two Agent lifetimes under the SAME fixed millisecond produce DIFFERENT event_id values', async () => {
    pinClock()
    const a = await firstEventOfALifetime('session_start')
    // The first lifetime is over before the second begins — a restart. Stopping
    // it here (not only in afterEach) is what makes this "two lifetimes" and not
    // "two Agents at once".
    await a.lifetime.agent.stop()
    const b = await firstEventOfALifetime('session_start')

    // Two lifetimes, two outbox files. Had they shared a logDir the outbox line
    // counts elsewhere in this file would mean nothing.
    expect(a.lifetime.logDir).not.toBe(b.lifetime.logDir)

    // Both frames were stamped by the same pinned clock, so the only thing that
    // can tell them apart is the identity itself.
    expect(a.frame.timestamp).toBe(FIXED)
    expect(b.frame.timestamp).toBe(FIXED)
    expect(a.frame.event_id).not.toBe(b.frame.event_id)
    expect(new Set([a.frame.event_id, b.frame.event_id]).size).toBe(2)
  })

  it('Test 2: the id is a UUID and carries no trace of Date.now()', async () => {
    pinClock()
    const { frame } = await firstEventOfALifetime('session_start')

    expect(frame.event_id).toMatch(UUID_RE)
    expect(String(frame.event_id)).not.toContain(String(FIXED))
  })

  it('Test 3: the event_id in the outbox line IS the event_id on the wire — minted once, object kept', async () => {
    pinClock()
    const { frame, lifetime } = await firstEventOfALifetime('file_upload')

    const lines = lifetime.outboxEvents()
    expect(lines).toHaveLength(1)
    expect(lines[0].event_id).toBe(frame.event_id)
  })

  it('Test 4: a reconnect replays the STORED object — same event_id, no new outbox line', async () => {
    pinClock()
    const { frame, lifetime } = await firstEventOfALifetime('printing')
    expect(lifetime.outboxEvents()).toHaveLength(1)

    // The stub never acked, so the event is still pending. Cut the link; the
    // Agent reconnects on its own (reconnectBaseDelayMs is 2000) and replays
    // `outbox.pending()`.
    lifetime.service.dropConnection()
    await lifetime.service.waitForConnections(2, 8000)
    const replayed = await lifetime.service.waitForCount((m) => m.type === 'event', 2, 8000)

    // A re-minted id here would make the server apply the event a second time.
    expect(replayed[1].event_id).toBe(frame.event_id)
    expect(replayed[1].event).toBe('printing')
    const lines = lifetime.outboxEvents()
    expect(lines).toHaveLength(1)
    expect(lines[0].event_id).toBe(frame.event_id)
  }, 15_000)

  it('Test 5: timestamp stays on the frame and in the outbox line — the server reads it', async () => {
    pinClock()
    const { frame, lifetime } = await firstEventOfALifetime('session_start')

    expect(typeof frame.timestamp).toBe('number')
    expect(frame.timestamp).toBe(FIXED)
    expect(lifetime.outboxEvents()[0].timestamp).toBe(FIXED)
  })

  it('Test 6 (control): three triggers through ONE lifetime give three distinct UUIDs, none shaped like the old timestamp-sequence', async () => {
    pinClock()
    const lifetime = await startLifetime()
    await lifetime.fire('capture_start')
    await lifetime.fire('file_upload')
    await lifetime.fire('printing')
    const frames = await lifetime.service.waitForCount((m) => m.type === 'event', 3)

    const ids = frames.map((f) => f.event_id as string)
    expect(new Set(ids).size).toBe(3)
    for (const id of ids) {
      expect(id).toMatch(UUID_RE)
      // The old shape, spelled out: `${timestamp}-${n}` for n = 0, 1, 2.
      for (const n of [0, 1, 2]) expect(id).not.toBe(`${FIXED}-${n}`)
    }
    // Order is carried by the outbox file position, not by the id.
    expect(lifetime.outboxEvents().map((e) => e.event)).toEqual(['capture_start', 'file_upload', 'printing'])
  })
})

// Audit D11: an event whose send was lost on a live socket (no close, so no
// reconnect) used to wait for the next reconnect. Only the interval timers are
// faked; the sockets, the trigger server and the reconnect setTimeout stay real.
describe('D11 — pending events are replayed every 60 s while connected', () => {
  it('replays the unacked event each minute, from one timer that survives a reconnect', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { frame, lifetime } = await firstEventOfALifetime('file_upload')

    vi.advanceTimersByTime(60_000)
    const replayed = await lifetime.service.waitForCount((m) => m.type === 'event', 2)
    expect(replayed[1].event_id).toBe(frame.event_id)

    // A reconnect replays once and must not leave a second replay timer behind.
    lifetime.service.dropConnection()
    await lifetime.service.waitForConnections(2, 8000)
    await lifetime.service.waitForCount((m) => m.type === 'event', 3, 8000)
    vi.advanceTimersByTime(60_000)
    await lifetime.service.waitForCount((m) => m.type === 'event', 4)
    await new Promise((r) => setTimeout(r, 100))
    expect(lifetime.eventFrames()).toHaveLength(4)
  }, 15_000)

  it('stop() leaves no interval timer behind', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { lifetime } = await firstEventOfALifetime('file_upload')
    await lifetime.agent.stop()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('an outbox write failure must not swallow the event', () => {
  it('still sends the event over a healthy WS when the outbox append throws (disk full / locked file)', async () => {
    const lifetime = await startLifetime()
    // A directory where the outbox file should be makes every append throw (EISDIR).
    fs.mkdirSync(path.join(lifetime.logDir, 'event-outbox.jsonl'))
    await lifetime.fire('session_start')
    const frame = await lifetime.service.waitForMessage((m) => m.type === 'event')
    expect(frame.event).toBe('session_start')
  })
})
