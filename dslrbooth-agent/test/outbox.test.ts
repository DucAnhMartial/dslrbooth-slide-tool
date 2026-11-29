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

  it('warns with the count and event_ids of events dropped for age', () => {
    const outbox = new EventOutbox(file, logger, () => now)
    outbox.append(event('expired-1', now - 24 * 60 * 60 * 1000 - 1))
    outbox.append(event('expired-2', now - 25 * 60 * 60 * 1000))
    outbox.append(event('live'))
    outbox.pending()
    const warns = vi.mocked(logger.warn).mock.calls.map((c) => String(c[0]))
    expect(warns.some((w) => w.includes('2') && w.includes('expired-1') && w.includes('expired-2'))).toBe(true)
  })

  it('survives a rename refused by a file lock: no throw, a warning, nothing lost, acks kept', () => {
    const outbox = new EventOutbox(file, logger, () => now)
    for (let index = 0; index < 101; index++) outbox.append(event(`evt-${index}`))
    const rename = vi.spyOn(fs, 'renameSync').mockImplementationOnce(() => {
      throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' })
    })
    try {
      expect(() => {
        for (let index = 0; index < 100; index++) outbox.markAcked(`evt-${index}`)
      }).not.toThrow()
      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('compaction'))
      expect(outbox.pending().map((item) => item.event_id)).toEqual(['evt-100'])
      expect(new EventOutbox(file, logger, () => now).pending().map((item) => item.event_id)).toEqual(['evt-100'])
    } finally {
      rename.mockRestore()
    }
  })

  it('compacts via a temp file and rename, never rewriting the outbox in place', () => {
    const outbox = new EventOutbox(file, logger, () => now)
    for (let index = 0; index < 101; index++) outbox.append(event(`evt-${index}`))
    const write = vi.spyOn(fs, 'writeFileSync')
    const rename = vi.spyOn(fs, 'renameSync')
    try {
      for (let index = 0; index < 100; index++) outbox.markAcked(`evt-${index}`)
      // appendFileSync delegates to writeFileSync with flag 'a'; only truncating writes matter here.
      const inPlace = write.mock.calls.filter((c) => c[0] === file && (c[2] as { flag?: string } | undefined)?.flag !== 'a')
      expect(inPlace).toEqual([])
      expect(rename).toHaveBeenCalledWith(`${file}.tmp`, file)
      expect(fs.existsSync(`${file}.tmp`)).toBe(false)
      expect(new EventOutbox(file, logger, () => now).pending().map((item) => item.event_id)).toEqual(['evt-100'])
    } finally {
      write.mockRestore()
      rename.mockRestore()
    }
  })

  it('fsyncs every append before returning, so a power cut cannot lose an event already sent', () => {
    const outbox = new EventOutbox(file, logger, () => now)
    const fsync = vi.spyOn(fs, 'fsyncSync')
    try {
      outbox.append(event('one'))
      expect(fsync).toHaveBeenCalledTimes(1)
      expect(new EventOutbox(file, logger, () => now).pending().map((item) => item.event_id)).toEqual(['one'])
    } finally {
      fsync.mockRestore()
    }
  })
})
