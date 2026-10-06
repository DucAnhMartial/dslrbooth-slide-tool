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
// Plan 18-04 — AGT-11, the Agent half: the service-pushed trigger list.
//
// dslrBooth fires ten trigger types and four of them reach nothing on the
// service. The Agent is told which types are worth forwarding by the service
// (a `forwardedEventTypes` field on the `config` frame) and drops the rest
// BEFORE the outbox, the wire and `agent_event_replay`. Everything below runs a
// REAL Agent against a REAL WebSocketServer and a REAL trigger HTTP request,
// and counts lines in the real `event-outbox.jsonl` — because the property is
// "no line is written", which a mock of `outbox.append` could only assert by
// restating the implementation.
//
// Every negative ("this type produced nothing") is followed by a SENTINEL
// event of an allowed type and the assertion is made only after the sentinel's
// own frame has arrived. Without that, "filtered" and "the test looked before
// anything had time to happen" are indistinguishable.
// ---------------------------------------------------------------------------

type TestLogger = Logger & { warn: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn> }

function makeLogger(): TestLogger {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    level: 'info',
    transports: [],
  } as unknown as TestLogger
}

const closers: Array<() => Promise<void>> = []

afterEach(async () => {
  vi.restoreAllMocks()
  while (closers.length) await closers.pop()?.()
})

/** A stand-in for the dslrBooth Local API. Nothing in this file calls it, but the Agent dials it on start. */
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
  messages(): any[]
  send(msg: unknown): void
  waitForMessage(predicate: (msg: any) => boolean, timeoutMs?: number): Promise<any>
}

/** A REAL WebSocketServer standing in for the Extension Service. It answers nothing on its own. */
async function startServiceStub(): Promise<ServiceStub> {
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await new Promise<void>((resolve, reject) => {
    wss.once('listening', () => resolve())
    wss.once('error', reject)
  })
  const address = wss.address()
  if (!address || typeof address === 'string') throw new Error('Missing service stub address')

  let activeSocket: WebSocket | null = null
  const received: any[] = []
  const waiters: Array<{ predicate: (m: any) => boolean; resolve: (m: any) => void }> = []

  wss.on('connection', (socket: WebSocket) => {
    activeSocket = socket
    socket.on('message', (data) => {
      let parsed: any
      try {
        parsed = JSON.parse(data.toString())
      } catch {
        return
      }
      received.push(parsed)
      for (const waiter of [...waiters]) {
        if (waiter.predicate(parsed)) {
          waiters.splice(waiters.indexOf(waiter), 1)
          waiter.resolve(parsed)
        }
      }
    })
  })

  closers.push(() => new Promise<void>((resolve) => wss.close(() => resolve())))

  return {
    url: `ws://127.0.0.1:${address.port}`,
    messages: () => received,
    send: (msg) => { activeSocket?.send(JSON.stringify(msg)) },
    waitForMessage: (predicate, timeoutMs = 2000) => {
      const existing = received.find(predicate)
      if (existing) return Promise.resolve(existing)
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timed out waiting for a matching message')), timeoutMs)
        waiters.push({ predicate, resolve: (m) => { clearTimeout(timer); resolve(m) } })
      })
    },
  }
}

/** Polls until `check` is true. A timeout is a FAILURE of the test, never a pass. */
async function waitUntil(check: () => boolean, what: string, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

interface Harness {
  agent: ReturnType<typeof createAgent>
  service: ServiceStub
  triggerPort: number
  logDir: string
  logger: TestLogger
  /** Fires a dslrBooth trigger at the Agent's real HTTP trigger server. */
  fire(eventType: string): Promise<void>
  /** Event lines in the real outbox file — counted from the file, not from a spy. */
  outboxEventTypes(): string[]
  /** `event` frames that reached the service. */
  eventFrames(): string[]
}

/** Every Agent lifetime gets its OWN logDir: the outbox is a file at <logDir>/event-outbox.jsonl. */
async function setup(): Promise<Harness> {
  const boothStub = await startBoothStub()
  const service = await startServiceStub()
  const triggerPort = await getEphemeralPort()
  const logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-event-filter-'))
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
  const logger = makeLogger()
  const agent = createAgent(config, logger)
  closers.push(() => agent.stop())

  await agent.start()
  // The Agent pulls its configuration on connect. Waiting for that request
  // proves the link is up and that the service stub is the party that decides
  // whether anything is ever answered.
  await service.waitForMessage((m) => m.type === 'config_request')

  const outboxFile = path.join(logDir, 'event-outbox.jsonl')
  return {
    agent,
    service,
    triggerPort,
    logDir,
    logger,
    fire: async (eventType) => {
      const res = await fetch(`http://127.0.0.1:${triggerPort}/dslrbooth-event?event_type=${encodeURIComponent(eventType)}`)
      expect(res.status).toBe(200)
    },
    outboxEventTypes: () => {
      if (!fs.existsSync(outboxFile)) return []
      return fs.readFileSync(outboxFile, 'utf8')
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => JSON.parse(line))
        .filter((line) => line.type === 'event')
        .map((line) => line.event as string)
    },
    eventFrames: () => service.messages().filter((m) => m.type === 'event').map((m) => m.event as string),
  }
}

/** The six types the service handles — the realistic shape of the pushed list. */
const SIX = ['capture_start', 'file_upload', 'printing', 'processing_start', 'session_end', 'session_start']

/** Pushes a `config` frame carrying the list and waits for the Agent to have applied a list. */
async function pushList(h: Harness, list: unknown, appliedCheck: () => boolean): Promise<void> {
  h.service.send({ type: 'config', data: { forwardedEventTypes: list } })
  await waitUntil(appliedCheck, 'the Agent to apply the pushed list')
}

/**
 * Frames are handled in arrival order, so a harmless `logLevel` frame sent AFTER
 * the one under test proves the earlier one has already been processed — whether
 * or not it produced a warning. Waiting for the WARNING instead would turn a
 * missing warning into a timeout, which is a red for the wrong reason.
 */
async function afterPriorFramesProcessed(h: Harness): Promise<void> {
  h.service.send({ type: 'config', data: { logLevel: 'verbose' } })
  await waitUntil(() => h.agent.live.logLevel === 'verbose', 'the Agent to process the marker frame')
}

describe('AGT-11 — the Agent drops trigger types the service does not handle', () => {
  it('Test 1 (tracer): a type outside the pushed list writes no outbox line and sends no event frame', async () => {
    const h = await setup()
    await pushList(h, SIX, () => h.agent.live.getForwardedEventTypes() !== null)

    await h.fire('countdown')
    // The sentinel: an allowed type fired AFTER the filtered one. Once its
    // frame has arrived, anything the filtered type was going to cause has had
    // the same time to arrive and has not.
    await h.fire('session_start')
    await h.service.waitForMessage((m) => m.type === 'event' && m.event === 'session_start')

    expect(h.outboxEventTypes()).toEqual(['session_start'])
    expect(h.eventFrames()).toEqual(['session_start'])
  })

  it('Test 2 (control): a type inside the pushed list writes exactly one outbox line and sends exactly one event frame', async () => {
    const h = await setup()
    await pushList(h, SIX, () => h.agent.live.getForwardedEventTypes() !== null)

    await h.fire('printing')
    await h.service.waitForMessage((m) => m.type === 'event' && m.event === 'printing')

    expect(h.outboxEventTypes()).toEqual(['printing'])
    expect(h.eventFrames()).toEqual(['printing'])
  })

  it('Test 3: before any list has been received the Agent forwards EVERYTHING, including a type outside the six', async () => {
    const h = await setup()
    // The stub never answered the config_request. This is the half that makes
    // an old service, or a service not yet deployed, harmless to a new Agent.
    expect(h.agent.live.getForwardedEventTypes()).toBeNull()

    await h.fire('countdown')
    await h.service.waitForMessage((m) => m.type === 'event' && m.event === 'countdown')

    expect(h.outboxEventTypes()).toEqual(['countdown'])
    expect(h.eventFrames()).toEqual(['countdown'])
  })

  it('Test 4: the list is read at call time — a second config frame changes what is forwarded without a restart', async () => {
    const h = await setup()
    await pushList(h, ['session_start'], () => h.agent.live.getForwardedEventTypes() !== null)

    await h.fire('file_upload')
    await h.fire('session_start')
    await h.service.waitForMessage((m) => m.type === 'event' && m.event === 'session_start')
    expect(h.eventFrames()).toEqual(['session_start'])

    // The consumer that captured the Set at construction would still drop
    // file_upload here, and UI-02 would look finished while doing nothing
    // (08-RESEARCH Pitfall 4).
    await pushList(h, ['session_start', 'file_upload'], () => h.agent.live.getForwardedEventTypes()?.has('file_upload') === true)
    await h.fire('file_upload')
    await h.service.waitForMessage((m) => m.type === 'event' && m.event === 'file_upload')

    expect(h.eventFrames()).toEqual(['session_start', 'file_upload'])
    expect(h.outboxEventTypes()).toEqual(['session_start', 'file_upload'])
  })

  it('Test 5: a filtered session_end STILL resets the display to idle — bookkeeping runs before the filter', async () => {
    const h = await setup()
    // A list that does NOT contain session_end.
    await pushList(h, ['session_start', 'file_upload'], () => h.agent.live.getForwardedEventTypes() !== null)

    // Make the reset observable rather than a no-op against the initial idle state.
    h.service.send({ type: 'announcement', data: { guestName: 'Lan', endsAt: 999, queueLength: 1 } })
    const deadline = Date.now() + 2000
    let announcing = await (await fetch(`http://127.0.0.1:${h.triggerPort}/display-state`)).json()
    while (announcing.phase !== 'announcing' && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10))
      announcing = await (await fetch(`http://127.0.0.1:${h.triggerPort}/display-state`)).json()
    }
    expect(announcing.phase).toBe('announcing')

    await h.fire('session_end')
    const idle = await (await fetch(`http://127.0.0.1:${h.triggerPort}/display-state`)).json()
    expect(idle.phase).toBe('idle')
    expect(idle.guestName).toBeNull()
    expect(idle.endsAt).toBeNull()

    // And it was filtered: a sentinel, then nothing for session_end.
    await h.fire('session_start')
    await h.service.waitForMessage((m) => m.type === 'event' && m.event === 'session_start')
    expect(h.outboxEventTypes()).toEqual(['session_start'])
    expect(h.eventFrames()).toEqual(['session_start'])
  })
})

describe('AGT-11 — fail open: a list that cannot be trusted is ignored and the Agent keeps forwarding everything', () => {
  // An empty list applied literally would make the Agent drop EVERY event and
  // lose every guest's photo with no error anywhere. Worse than any defect
  // AGT-11 fixes, so every untrustworthy shape must be ignored with a warning.
  const BAD_SHAPES: Array<[string, unknown]> = [
    ['an empty array (Test 9)', []],
    ['null (Test 10)', null],
    ['a string, not an array (Test 11)', 'session_start'],
    ['an array with a non-string element (Test 12)', ['session_start', 42]],
  ]

  it.each(BAD_SHAPES)('%s is ignored with a warning naming the field, and everything is still forwarded', async (_label, bad) => {
    const h = await setup()
    h.service.send({ type: 'config', data: { forwardedEventTypes: bad } })
    await afterPriorFramesProcessed(h)

    expect(h.agent.live.getForwardedEventTypes()).toBeNull()
    expect(h.logger.warn.mock.calls.some((call) => String(call[0]).includes('forwardedEventTypes'))).toBe(true)

    // A type that is NOT one of the six — dropped under any applied list.
    await h.fire('countdown')
    await h.service.waitForMessage((m) => m.type === 'event' && m.event === 'countdown')
    expect(h.outboxEventTypes()).toEqual(['countdown'])
    expect(h.eventFrames()).toEqual(['countdown'])
  })

  it('Test 13: a bad list arriving AFTER a good one keeps the good one — it does not reset to "forward everything" or to empty', async () => {
    const h = await setup()
    await pushList(h, ['session_start'], () => h.agent.live.getForwardedEventTypes() !== null)
    const warnsBefore = h.logger.warn.mock.calls.length

    h.service.send({ type: 'config', data: { forwardedEventTypes: [] } })
    await afterPriorFramesProcessed(h)

    expect([...(h.agent.live.getForwardedEventTypes() ?? [])]).toEqual(['session_start'])
    expect(h.logger.warn.mock.calls.length).toBeGreaterThan(warnsBefore)

    // Still filtering with the good list: countdown dropped, sentinel through.
    await h.fire('countdown')
    await h.fire('session_start')
    await h.service.waitForMessage((m) => m.type === 'event' && m.event === 'session_start')
    expect(h.outboxEventTypes()).toEqual(['session_start'])
    expect(h.eventFrames()).toEqual(['session_start'])
  })
})
