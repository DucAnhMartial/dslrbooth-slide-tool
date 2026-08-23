import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { EventOutbox, type OutboxEvent } from '../src/outbox'
import type { Logger } from '../src/logging/logger'

describe('EventOutbox', () => {
  let dir: string
  let file: string
  let now: number
  let logger: Logger

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'event-outbox-'))
    file = path.join(dir, 'outbox.jsonl')
    now = 2_000_000_000
    logger = { warn: vi.fn() } as unknown as Logger
  })

  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  const event = (id: string, timestamp = now): OutboxEvent => ({
    type: 'event', event_id: id, event: 'file_upload', timestamp,
  })

  it('roundtrips appended events in file order', () => {
    const outbox = new EventOutbox(file, logger, () => now)
    outbox.append(event('one'))
    outbox.append(event('two'))
    expect(new EventOutbox(file, logger, () => now).pending().map((item) => item.event_id)).toEqual(['one', 'two'])
  })

  it('persists acknowledgements across restart', () => {
    const outbox = new EventOutbox(file, logger, () => now)
    outbox.append(event('one'))
    outbox.append(event('two'))
    outbox.markAcked('one')
    expect(new EventOutbox(file, logger, () => now).pending().map((item) => item.event_id)).toEqual(['two'])
  })

  it('compacts after one hundred acknowledgements and keeps unacked events', () => {
    const outbox = new EventOutbox(file, logger, () => now)
    for (let index = 0; index < 101; index++) outbox.append(event(`evt-${index}`))
    for (let index = 0; index < 100; index++) outbox.markAcked(`evt-${index}`)
    expect(outbox.pending().map((item) => item.event_id)).toEqual(['evt-100'])
    expect(fs.readFileSync(file, 'utf8')).not.toContain('"_acked"')
  })

  it('drops entries older than 24 hours at compaction', () => {
    const outbox = new EventOutbox(file, logger, () => now)
    outbox.append(event('expired', now - 24 * 60 * 60 * 1000 - 1))
    outbox.append(event('live'))
    expect(outbox.pending().map((item) => item.event_id)).toEqual(['live'])
    expect(fs.readFileSync(file, 'utf8')).not.toContain('expired')
  })

  it('skips corrupt lines without losing valid replay order', () => {
    fs.writeFileSync(file, `${JSON.stringify(event('one'))}\nnot-json\n${JSON.stringify(event('two'))}\n`)
    const outbox = new EventOutbox(file, logger, () => now)
    expect(outbox.pending().map((item) => item.event_id)).toEqual(['one', 'two'])
    expect(logger.warn).toHaveBeenCalled()
  })
})
