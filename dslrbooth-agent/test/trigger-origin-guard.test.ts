import { afterEach, describe, expect, it, vi } from 'vitest'
import http from 'http'
import { createTriggerServer } from '../src/triggers/server'
import type { Logger } from '../src/logging/logger'

// A web page in the booth PC's browser can reach 127.0.0.1 (CSRF) or a
// rebound DNS name (DNS rebinding). dslrBooth's own HTTP client sends no
// Sec-Fetch-* headers and a loopback Host, so those two checks separate it
// from a browser request without any token.

const PORT = 34571
const logger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as unknown as Logger
let server: { close: () => Promise<void> } | null = null

afterEach(async () => {
  await server?.close()
  server = null
})

async function start(onEvent = vi.fn()) {
  server = createTriggerServer({ port: PORT, onEvent }, logger)
  await new Promise((r) => setTimeout(r, 50))
  return onEvent
}

function get(path: string, headers: Record<string, string> = {}): Promise<number> {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path, headers }, (res) => {
      res.resume()
      resolve(res.statusCode ?? 0)
    }).on('error', reject)
  })
}

describe('trigger server rejects browser cross-site and rebinding requests', () => {
  it('plain request like dslrBooth sends → 200 and the event is forwarded', async () => {
    const onEvent = await start()
    expect(await get('/dslrbooth-event?event_type=session_start')).toBe(200)
    expect(onEvent).toHaveBeenCalledWith('session_start', {})
  })

  it('localhost Host is accepted', async () => {
    await start()
    expect(await get('/health', { host: `localhost:${PORT}` })).toBe(200)
  })

  it('cross-site browser request → 403 and nothing is forwarded', async () => {
    const onEvent = await start()
    expect(await get('/dslrbooth-event?event_type=file_upload', { 'sec-fetch-site': 'cross-site' })).toBe(403)
    expect(onEvent).not.toHaveBeenCalled()
  })

  it('same-site (not same-origin) browser request → 403', async () => {
    await start()
    expect(await get('/display-state', { 'sec-fetch-site': 'same-site' })).toBe(403)
  })

  it('DNS-rebinding Host → 403', async () => {
    const onEvent = await start()
    expect(await get('/dslrbooth-event?event_type=file_upload', { host: `evil.example:${PORT}` })).toBe(403)
    expect(onEvent).not.toHaveBeenCalled()
  })

  it('/display opened by the launcher and its own polling (same-origin / none) → 200', async () => {
    await start()
    expect(await get('/display', { 'sec-fetch-site': 'none' })).toBe(200)
    expect(await get('/display-state', { 'sec-fetch-site': 'same-origin' })).toBe(200)
  })
})
