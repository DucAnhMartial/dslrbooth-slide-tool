import { afterEach, expect, it, vi } from 'vitest'
import http from 'http'
import { createTriggerServer } from '../src/triggers/server'
import type { Logger } from '../src/logging/logger'

// Audit K11: trigger params carry guest share URLs; the log keeps their keys only.
const PORT = 34573
let server: { close: () => Promise<void> } | null = null
afterEach(async () => { await server?.close(); server = null })

it('logs the event type and param keys, never param values', async () => {
  const info = vi.fn()
  const logger = { info, warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as unknown as Logger
  const onEvent = vi.fn()
  server = createTriggerServer({ port: PORT, onEvent }, logger)
  await new Promise((r) => setTimeout(r, 50))
  const url = encodeURIComponent('https://share.example/secret-photo-123')
  await new Promise<void>((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path: `/dslrbooth-event?event_type=file_upload&param1=${url}` }, (res) => {
      res.resume(); resolve()
    }).on('error', reject)
  })
  expect(onEvent).toHaveBeenCalledWith('file_upload', { param1: 'https://share.example/secret-photo-123' })
  const lines = info.mock.calls.map((call) => String(call[0])).join('\n')
  expect(lines).toContain('Trigger received: file_upload')
  expect(lines).toContain('param1')
  expect(lines).not.toContain('secret-photo-123')
})
