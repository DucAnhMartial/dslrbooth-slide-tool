import { describe, expect, it, vi } from 'vitest'

const sockets: Array<{ handlers: Record<string, (arg: unknown) => void> }> = []
vi.mock('ws', () => {
  const ctor = vi.fn(() => {
    const handlers: Record<string, (arg: unknown) => void> = {}
    const sock = {
      readyState: 1,
      handlers,
      on: vi.fn((ev: string, fn: (arg: unknown) => void) => { handlers[ev] = fn }),
      send: vi.fn(),
      close: vi.fn(),
      removeAllListeners: vi.fn(),
    }
    sockets.push(sock)
    return sock
  })
  Object.assign(ctor, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 })
  return { default: ctor, WebSocket: ctor }
})

import { WsConnection } from '../src/websocket/connection'
import type { Logger } from '../src/logging/logger'

describe('WsConnection debug log redaction', () => {
  it('never logs message bodies (config carries dslrBoothPassword)', () => {
    const lines: string[] = []
    const record = (m: string) => { lines.push(m) }
    const logger = { info: record, warn: record, error: record, debug: record } as unknown as Logger
    const conn = new WsConnection({
      url: 'ws://x.test/agent', reconnectBaseDelayMs: 1000, reconnectMaxDelayMs: 1000, heartbeatIntervalMs: 60_000,
    }, logger)
    conn.connect()
    const sock = sockets[0]
    sock.handlers.message(Buffer.from(JSON.stringify({ type: 'config', dslrBoothPassword: 'hunter2-secret' })))
    conn.send({ type: 'ack', jobId: 'j1', action: 'start_session', echo: { dslrBoothPassword: 'hunter2-secret' } })

    expect(lines.join('\n')).not.toContain('hunter2-secret')
    expect(lines.some((l) => l.includes('config'))).toBe(true)
    expect(lines.some((l) => l.includes('ack') && l.includes('j1') && l.includes('start_session'))).toBe(true)
  })
})
