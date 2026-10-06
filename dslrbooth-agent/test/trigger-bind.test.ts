import { afterEach, describe, expect, it } from 'vitest'
import http from 'http'
import net from 'net'
import os from 'os'
import type { Logger } from '../src/logging/logger'
import { createTriggerServer } from '../src/triggers/server'

// ---------------------------------------------------------------------------
// Plan 18-06 — AGT-12: the trigger server listens on loopback only.
//
// `/dslrbooth-event` authenticates nothing, so the listening surface IS the
// access check (audit M12, ASVS V4). "Only loopback" is a property of the
// kernel's answer to a real connection, so it is pinned the same way
// agent-lifecycle.test.ts pins its bind properties — by asking the OS:
//
//   probe 1  a connect to the host's non-loopback IPv4 is REFUSED
//   probe 2  (the control) the same connect, same helper, same kind of port,
//            to a server deliberately bound to every interface SUCCEEDS
//
// Without probe 2, probe 1's ECONNREFUSED could come from any network reason
// at all (no route, a firewall, an address that does not exist) and would
// prove nothing about the bind (Pitfall A12-1).
//
// What this file cannot prove is topology. A second machine on the booth LAN
// being refused while dslrBooth on the booth PC still gets through is UAT A-12
// (.planning/UAT-PENDING-v1.1.md), not a unit test.
// ---------------------------------------------------------------------------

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
  while (closers.length) await closers.pop()?.()
})

/**
 * The only address in this file that stands for "every interface". Two cases
 * bind it, one at a time, each closed in a finally inside its own case: the
 * probe-2 control, and the probe-5 occupant (the exact stand-in used by
 * agent-lifecycle.test.ts:276,309, whose meaning after the loopback change is
 * what probe 5 pins). Everything else binds 127.0.0.1.
 */
const EVERY_INTERFACE = '0.0.0.0'

/** First IPv4 address that is not loopback, or undefined on a host with none. */
function nonLoopbackIPv4(): string | undefined {
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal) return a.address
    }
  }
  return undefined
}

/** Picks a free TCP port by binding a throwaway loopback listener and releasing it. */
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

/**
 * One real connection, reported as what the OS said. Anything that is not a
 * connect or an ECONNREFUSED comes back under its own name (EHOSTUNREACH,
 * ETIMEDOUT, TIMEOUT, ...) so a red test shows WHY it is red.
 */
function probe(host: string, port: number): Promise<string> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port })
    const timer = setTimeout(() => {
      socket.destroy()
      resolve('TIMEOUT')
    }, 2000)
    socket.once('connect', () => {
      clearTimeout(timer)
      socket.destroy()
      resolve('connected')
    })
    socket.once('error', (err: NodeJS.ErrnoException) => {
      clearTimeout(timer)
      socket.destroy()
      resolve(err.code ?? err.message)
    })
  })
}

/** Resolves once something accepts a loopback connection on `port`. */
async function waitListening(port: number): Promise<void> {
  for (let i = 0; i < 40; i++) {
    if ((await probe('127.0.0.1', port)) === 'connected') return
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error(`nothing started listening on 127.0.0.1:${port}`)
}

function startTrigger(
  port: number,
  handlers: { onEvent?: (t: string, p: Record<string, string>) => void; onError?: (e: Error) => void } = {},
) {
  const trigger = createTriggerServer(
    { port, onEvent: handlers.onEvent ?? (() => {}), onError: handlers.onError },
    makeLogger(),
  )
  closers.push(() => trigger.close())
  return trigger
}

function get(url: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (c) => (body += c))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
      })
      .on('error', reject)
  })
}

const lanAddress = nonLoopbackIPv4()
const noInterface = lanAddress === undefined
const NO_INTERFACE_NOTE =
  ' [SKIPPED: this host has no non-loopback IPv4 address, so there is NO automated evidence for AGT-12 here — rely on UAT A-12]'

// A skipped case is not evidence. Say so on stderr as well as in the skipped titles.
if (noInterface) {
  // eslint-disable-next-line no-console
  console.warn(`AGT-12 trigger-bind:${NO_INTERFACE_NOTE}`)
}

describe('AGT-12: the trigger server listens on loopback only', () => {
  it.skipIf(noInterface)(
    `a connect to the host's non-loopback IPv4 on the trigger port is refused${noInterface ? NO_INTERFACE_NOTE : ''}`,
    async () => {
      const port = await getEphemeralPort()
      startTrigger(port)
      await waitListening(port)

      expect(await probe(lanAddress as string, port)).toBe('ECONNREFUSED')
    },
  )

  it.skipIf(noInterface)(
    `CONTROL: the same probe against a server deliberately bound to every interface connects${noInterface ? NO_INTERFACE_NOTE : ''}`,
    async () => {
      const port = await getEphemeralPort()
      const control = http.createServer((_req, res) => res.end('control'))
      await new Promise<void>((resolve, reject) => {
        control.once('error', reject)
        control.listen(port, EVERY_INTERFACE, () => resolve())
      })
      try {
        expect(await probe(lanAddress as string, port)).toBe('connected')
      } finally {
        await new Promise<void>((resolve) => {
          control.close(() => resolve())
          control.closeAllConnections?.()
        })
      }
    },
  )

  it('loopback still reaches /dslrbooth-event: HTTP 200 and onEvent called once with the event type', async () => {
    const port = await getEphemeralPort()
    const events: Array<[string, Record<string, string>]> = []
    startTrigger(port, { onEvent: (type, params) => events.push([type, params]) })
    await waitListening(port)

    const res = await get(`http://127.0.0.1:${port}/dslrbooth-event?event_type=session_start`)

    expect(res.status).toBe(200)
    expect(events).toEqual([['session_start', {}]])
  })

  it('a port already held on every interface still reaches onError as EADDRINUSE (the two agent-lifecycle cases keep their meaning)', async () => {
    const port = await getEphemeralPort()
    const occupant = net.createServer()
    await new Promise<void>((resolve, reject) => {
      occupant.once('error', reject)
      occupant.listen(port, EVERY_INTERFACE, () => resolve())
    })
    try {
      const errors: NodeJS.ErrnoException[] = []
      startTrigger(port, { onError: (e) => errors.push(e as NodeJS.ErrnoException) })
      await new Promise((resolve) => setImmediate(resolve))

      expect(errors).toHaveLength(1)
      expect(errors[0].code).toBe('EADDRINUSE')
    } finally {
      await new Promise<void>((resolve) => occupant.close(() => resolve()))
    }
  })

  it('onError fires within ONE turn of the event loop of createTriggerServer returning (the handler is registered in the same synchronous block as listen)', async () => {
    const port = await getEphemeralPort()
    const occupant = net.createServer()
    await new Promise<void>((resolve, reject) => {
      occupant.once('error', reject)
      occupant.listen(port, '127.0.0.1', () => resolve())
    })
    try {
      let reported = false
      startTrigger(port, { onError: () => { reported = true } })
      expect(reported).toBe(false)

      await new Promise((resolve) => setImmediate(resolve))

      expect(reported).toBe(true)
    } finally {
      await new Promise<void>((resolve) => occupant.close(() => resolve()))
    }
  })
})
