import fs from 'fs'
import path from 'path'
import type { Logger } from './logging/logger'

export interface OutboxEvent {
  event_id: string
  timestamp?: number
  [key: string]: unknown
}

interface AckLine { _acked: string }

const MAX_AGE_MS = 24 * 60 * 60 * 1000
const COMPACT_AFTER_ACKS = 100

export class EventOutbox {
  private acked = new Set<string>()
  private ackLines = 0

  constructor(
    private readonly filePath: string,
    private readonly logger: Logger,
    private readonly now: () => number = Date.now,
  ) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    this.scan().forEach((line) => {
      if ('_acked' in line && typeof line._acked === 'string') {
        this.acked.add(line._acked)
        this.ackLines++
      }
    })
  }

  append(event: OutboxEvent): void {
    // fsync: the event goes on the wire right after this, and a power cut must
    // not leave it sent-but-unrecorded with no copy to replay (audit D10).
    // Acks stay unsynced: a lost ack only replays an event the server dedupes.
    const fd = fs.openSync(this.filePath, 'a')
    try {
      fs.writeSync(fd, `${JSON.stringify(event)}\n`, null, 'utf8')
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
  }

  markAcked(eventId: string): void {
    if (this.acked.has(eventId)) return
    this.acked.add(eventId)
    this.ackLines++
    fs.appendFileSync(this.filePath, `${JSON.stringify({ _acked: eventId })}\n`, 'utf8')
    if (this.ackLines >= COMPACT_AFTER_ACKS) this.compact()
  }

  pending(): OutboxEvent[] {
    const cutoff = this.now() - MAX_AGE_MS
    const pending = this.scan().filter((line): line is OutboxEvent => !('_acked' in line))
      .filter((event) => !this.acked.has(event.event_id))
    const live = pending.filter((event) => typeof event.timestamp !== 'number' || event.timestamp >= cutoff)
    if (live.length !== pending.length) {
      const dropped = pending.filter((event) => !live.includes(event)).map((event) => event.event_id)
      this.logger.warn(`Event outbox dropped ${dropped.length} unacked event(s) older than 24h: ${dropped.join(', ')}`)
      this.compact(live)
    }
    return live
  }

  private scan(): Array<OutboxEvent | AckLine> {
    if (!fs.existsSync(this.filePath)) return []
    const lines: Array<OutboxEvent | AckLine> = []
    for (const raw of fs.readFileSync(this.filePath, 'utf8').split('\n')) {
      if (!raw.trim()) continue
      try {
        const value = JSON.parse(raw) as Record<string, unknown>
        if (typeof value._acked === 'string') lines.push({ _acked: value._acked })
        else if (typeof value.event_id === 'string') lines.push(value as OutboxEvent)
        else this.logger.warn('Event outbox skipped a line without event_id')
      } catch {
        this.logger.warn('Event outbox skipped a corrupt JSONL line')
      }
    }
    return lines
  }

  private compact(events = this.scan().filter((line): line is OutboxEvent =>
    !('_acked' in line) && !this.acked.has(line.event_id)
  )): void {
    const content = events.map((event) => JSON.stringify(event)).join('\n')
    // Write-then-rename: a crash mid-write must not truncate the only copy of unacked events.
    const tmp = `${this.filePath}.tmp`
    try {
      // fsync before rename: NTFS may commit the rename before the data, and a
      // booth losing power then would leave an empty outbox.
      const fd = fs.openSync(tmp, 'w')
      try {
        fs.writeSync(fd, content ? `${content}\n` : '', null, 'utf8')
        fs.fsyncSync(fd)
      } finally {
        fs.closeSync(fd)
      }
      fs.renameSync(tmp, this.filePath)
    } catch (err) {
      // An antivirus or indexer holding the file makes rename throw EPERM/EBUSY on
      // Windows. The original file is intact and the acked set is kept, so the
      // next ack retries the compaction; nothing is lost by skipping this one.
      this.logger.warn(`Event outbox compaction skipped: ${(err as Error).message}`)
      return
    }
    this.acked.clear()
    this.ackLines = 0
  }
}
