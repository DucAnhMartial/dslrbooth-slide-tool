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
// Plan 18-05 — AGT-08, wired end to end.
//
// test/command-retry-until-ready.test.ts proves the command handler cancels on
// a generation change. It cannot prove the generation ever CHANGES in a real
// Agent: that is the wiring from the trigger server's onEvent, through the
// counter in createAgent(), to the getter the handler reads. This file drives
// that whole path with a real Agent, a real WebSocketServer, a real HTTP
// trigger and a booth that is never ready.
//
// The second case also pins an ORDERING: the counter is bumped BEFORE the
// AGT-11 filter. A session_start the service does not handle is still a local
// session that has started, and a command in flight must see it.
// ---------------------------------------------------------------------------

const LOCAL_ABORT = 'a local session started while waiting for the start screen'
const NOT_READY = 'The booth is not on the start screen'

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
  while (closers.length) await closers.pop()?.()
})

/** A dslrBooth Local API that is never on the start screen, and counts how often it is asked. */
async function startBusyBoothStub(): Promise<{ port: number; calls(): number }> {
  let calls = 0
  const server = http.createServer((_req, res) => {
    calls += 1
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ IsSuccessful: false, ErrorMessage: 'The booth is not on the start screen' }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing stub address')
  closers.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
  return { port: address.port, calls: () => calls }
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

  let activeSocket: WebSocket | null = null
  const received: any[] = []
  const waiters: Array<() => void> = []

  wss.on('connection', (socket: WebSocket) => {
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
    messages: () => received,
    send: (msg) => { activeSocket?.send(JSON.stringify(msg)) },
    waitForMessage: (predicate, timeoutMs = 2000) =>
      waitFor(() => received.find(predicate), 'a matching message', timeoutMs),
  }
}


async function startAgent(): Promise<{
  agent: ReturnType<typeof createAgent>
  service: ServiceStub
  booth: { port: number; calls(): number }
  fire(eventType: string): Promise<void>
}> {
  const booth = await startBusyBoothStub()
  const service = await startServiceStub()
  const triggerPort = await getEphemeralPort()
  const logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-local-session-'))
  closers.push(async () => { fs.rmSync(logDir, { recursive: true, force: true }) })
  const config: Config = {
    extensionServiceWsUrl: service.url,
    extensionServiceWsToken: 'test-token',
    dslrBoothApiPort: booth.port,
    dslrBoothPassword: 'test-password',
    triggerServerPort: triggerPort,
    logLevel: 'info',
    logDir,
    autoOpenDisplay: false,
    // Short enough that a missed cancel ends the command quickly, with an ack
    // whose message differs from the cancel's. A red here is then an assertion
    // on that message, never a vitest timeout.
    readyPollMs: 200,
    readyRetryTotalMs: 1_500,
  }
  const agent = createAgent(config, makeLogger())
  closers.push(() => agent.stop())
  await agent.start()
  await service.waitForMessage((m) => m.type === 'config_request')
  return {
    agent, service, booth,
    fire: async (eventType) => {
      const res = await fetch(`http://127.0.0.1:${triggerPort}/dslrbooth-event?event_type=${encodeURIComponent(eventType)}`)
      expect(res.status).toBe(200)
    },
  }
}

async function waitUntil(check: () => boolean, what: string, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

describe('AGT-08 — a real Agent cancels a waiting start_session when a local session_start arrives', () => {
  it('Test E1: a local session_start during the retry wait yields the local-session ack, not the not-ready ack', async () => {
    const h = await startAgent()
    h.service.send({ type: 'command', action: 'start_session', jobId: 'job-e1', mode: 'print' })
    await waitUntil(() => h.booth.calls() >= 1, 'the first booth call')

    await h.fire('session_start')

    const ack = await h.service.waitForMessage((m) => m.type === 'ack', 5000)
    expect(ack).toEqual({ type: 'ack', jobId: 'job-e1', ok: false, errorMessage: LOCAL_ABORT })
  })

  it('Test E2: the counter is bumped BEFORE the AGT-11 filter — a session_start the service does not handle still cancels', async () => {
    const h = await startAgent()
    // A pushed list WITHOUT session_start: that trigger is dropped before the outbox and the wire.
    h.service.send({ type: 'config', data: { forwardedEventTypes: ['file_upload', 'printing'] } })
    await waitUntil(() => h.agent.live.getForwardedEventTypes() !== null, 'the Agent to apply the pushed list')
    h.service.send({ type: 'command', action: 'start_session', jobId: 'job-e2', mode: 'print' })
    await waitUntil(() => h.booth.calls() >= 1, 'the first booth call')

    await h.fire('session_start')

    const ack = await h.service.waitForMessage((m) => m.type === 'ack', 5000)
    expect(ack).toEqual({ type: 'ack', jobId: 'job-e2', ok: false, errorMessage: LOCAL_ABORT })
    // And it really was filtered: nothing about it reached the wire.
    expect(h.service.messages().filter((m) => m.type === 'event')).toEqual([])
  })

  it('Test E3 (control): with no local session the same command ends at the retry deadline with the booth\'s own message', async () => {
    const h = await startAgent()
    h.service.send({ type: 'command', action: 'start_session', jobId: 'job-e3', mode: 'print' })

    const ack = await h.service.waitForMessage((m) => m.type === 'ack', 6000)
    expect(ack).toEqual({ type: 'ack', jobId: 'job-e3', ok: false, errorMessage: NOT_READY })
    expect(h.booth.calls()).toBeGreaterThan(1)
  })
})
