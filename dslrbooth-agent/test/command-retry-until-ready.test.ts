import { describe, expect, it, vi } from 'vitest'
import { createCommandHandler, type CommandDeps } from '../src/commands'

function harness(results: Array<{ isSuccessful: boolean; rawResponse?: string; errorMessage?: string }>) {
  let now = 1_000
  let activeJobId: string | undefined
  let localStartAt: number | null = null
  const send = vi.fn()
  const startSession = vi.fn(async () => results.shift() ?? {
    isSuccessful: false,
    errorMessage: 'The booth is not on the start screen',
  })
  const deps = {
    dslrBooth: { startSession } as unknown as CommandDeps['dslrBooth'],
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as unknown as CommandDeps['logger'],
    send,
    updateDisplay: vi.fn(),
    closeDisplay: vi.fn(async () => {}),
    setActiveJobId: (value: string | undefined) => { activeJobId = value },
    getLastLocalSessionStartAt: () => localStartAt,
    readyPollMs: 2_000,
    readyRetryTotalMs: 4_000,
    now: () => now,
    sleep: vi.fn(async (ms: number) => { now += ms }),
  } satisfies CommandDeps
  return {
    handle: createCommandHandler(deps), send, startSession,
    activeJobId: () => activeJobId,
    startLocalSession: () => { localStartAt = now + 1 },
    deps,
  }
}

describe('start_session readiness retry', () => {
  const busy = { isSuccessful: false, errorMessage: 'The booth is not on the start screen' }

  it('keeps the job stamped through busy responses and a later success', async () => {
    const h = harness([busy, busy, { isSuccessful: true, rawResponse: 'ok' }])
    await h.handle({ type: 'command', action: 'start_session', jobId: 'job-1' })
    expect(h.startSession).toHaveBeenCalledTimes(3)
    expect(h.activeJobId()).toBe('job-1')
    expect(h.send).toHaveBeenCalledOnce()
    expect(h.send).toHaveBeenCalledWith({ type: 'ack', jobId: 'job-1', ok: true, errorMessage: '' })
  })

  it('naks and clears the job when the retry window expires', async () => {
    const h = harness([busy, busy, busy])
    await h.handle({ type: 'command', action: 'start_session', jobId: 'job-2' })
    expect(h.startSession).toHaveBeenCalledTimes(3)
    expect(h.activeJobId()).toBeUndefined()
    expect(h.send).toHaveBeenLastCalledWith(expect.objectContaining({ ok: false }))
  })

  it('aborts when a walk-up guest starts locally during the wait', async () => {
    const h = harness([busy, busy])
    h.deps.sleep = vi.fn(async () => { h.startLocalSession() })
    await h.handle({ type: 'command', action: 'start_session', jobId: 'job-3' })
    expect(h.startSession).toHaveBeenCalledTimes(2)
    expect(h.activeJobId()).toBeUndefined()
    expect(h.send).toHaveBeenLastCalledWith({
      type: 'ack', jobId: 'job-3', ok: false,
      errorMessage: 'a local session started while waiting for the start screen',
    })
  })
})
