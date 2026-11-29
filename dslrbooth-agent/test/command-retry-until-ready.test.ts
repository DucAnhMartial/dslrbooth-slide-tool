import { describe, expect, it, vi } from 'vitest'
import { createCommandHandler, type CommandDeps } from '../src/commands'

const LOCAL_ABORT = 'a local session started while waiting for the start screen'

function harness(results: Array<{ isSuccessful: boolean; rawResponse?: string; errorMessage?: string }>) {
  let now = 1_000
  let activeJobId: string | undefined
  // AGT-08: the Agent's count of local session_start triggers. Bumping it does
  // NOT move `now`: a session_start and a command can share a millisecond.
  let generation = 0
  // Bumped by the Agent on every stop / socket status change (a drop AND the
  // reconnect that follows), so a reading taken at entry detects both.
  let connection = 0
  let startCalls = 0
  const startHooks = new Map<number, () => void>()
  const stamps: Array<string | undefined> = []
  const send = vi.fn()
  const startSession = vi.fn(async () => {
    startCalls += 1
    startHooks.get(startCalls)?.()
    return results.shift() ?? {
      isSuccessful: false,
      errorMessage: 'The booth is not on the start screen',
    }
  })
  const deps = {
    dslrBooth: { startSession } as unknown as CommandDeps['dslrBooth'],
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as unknown as CommandDeps['logger'],
    send,
    updateDisplay: vi.fn(),
    closeDisplay: vi.fn(async () => {}),
    setActiveJobId: (value: string | undefined) => { activeJobId = value; stamps.push(value) },
    getLocalSessionGeneration: () => generation,
    getConnectionGeneration: () => connection,
    readyPollMs: 2_000,
    readyRetryTotalMs: 4_000,
    now: () => now,
    // The fake sleep MUST advance `now`. Without it a case run against broken
    // code loops until the test times out instead of failing an assertion --
    // `readyRetryTotalMs` never elapses -- and a timeout is not evidence.
    sleep: vi.fn(async (ms: number) => { now += ms }),
  } satisfies CommandDeps
  return {
    handle: createCommandHandler(deps), send, startSession,
    activeJobId: () => activeJobId,
    /** Every value passed to setActiveJobId, in order. */
    stamps: () => stamps,
    startLocalSession: () => { generation += 1 },
    stop: () => { connection += 1 },
    /** A drop and an immediate reconnect: the socket looks connected again. */
    reconnect: () => { connection += 2 },
    advance: (ms: number) => { now += ms },
    /** Runs `fn` inside the n-th (1-based) dslrBooth.startSession call, before it returns. */
    onStartSessionCall: (n: number, fn: () => void) => { startHooks.set(n, fn) },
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
    // A real wait takes time AND a guest presses start during it.
    h.deps.sleep = vi.fn(async (ms: number) => { h.advance(ms); h.startLocalSession() })
    await h.handle({ type: 'command', action: 'start_session', jobId: 'job-3' })
    // WR-04 (18-08): the old assertion here said two calls, which pinned the very
    // behaviour WR-04 describes as wrong (one extra booth call after the guest
    // had already started). Changing a passing assertion is the deliberate
    // exception and is named in the SUMMARY. The sleep assertion is what tells
    // "window closed" from "loop disabled", and what separates this case from
    // Test 7, where sleep is never called.
    expect(h.startSession).toHaveBeenCalledTimes(1)
    expect(h.deps.sleep).toHaveBeenCalledTimes(1)
    expect(h.activeJobId()).toBeUndefined()
    expect(h.send).toHaveBeenLastCalledWith({
      type: 'ack', jobId: 'job-3', ok: false,
      errorMessage: LOCAL_ABORT,
    })
  })
})

// ---------------------------------------------------------------------------
// AGT-08 (P12-LOCAL-START-EQUALITY). The decision to cancel is a generation
// counter, never a comparison of two millisecond timestamps. Tests 7 and 8 are
// two different holes; only Test 8 separates the counter from a `>=` patch.
// ---------------------------------------------------------------------------
describe('AGT-08 — a local session_start cancels the retry loop however its timestamp compares', () => {
  const busy = { isSuccessful: false, errorMessage: 'The booth is not on the start screen' }

  it('Test 7 (equal millisecond): a session_start observed after arrival in the SAME millisecond still cancels', async () => {
    const h = harness([busy, busy, busy])
    // Fired inside the first booth call: after the command arrived, with the
    // fake clock still at the arrival millisecond. A timestamp comparison sees
    // two equal numbers here and cannot call it "later".
    h.onStartSessionCall(1, () => h.startLocalSession())

    await h.handle({ type: 'command', action: 'start_session', jobId: 'job-7' })

    expect(h.startSession).toHaveBeenCalledTimes(1)
    expect(h.deps.sleep).not.toHaveBeenCalled()
    expect(h.activeJobId()).toBeUndefined()
    expect(h.send).toHaveBeenCalledOnce()
    expect(h.send).toHaveBeenLastCalledWith({ type: 'ack', jobId: 'job-7', ok: false, errorMessage: LOCAL_ABORT })
  })

  it('Test 8 (the discriminating case): a session_start fired DURING await closeDisplay() means startSession is called exactly 0 times', async () => {
    const h = harness([busy, busy, busy])
    // closeDisplay takes real time, and the local session starts inside it. The
    // arrival timestamp is read AFTER this await, so the session's timestamp
    // is EARLIER than it: neither `>` nor `>=` can see it. Only a generation
    // snapshotted before the await can.
    h.deps.closeDisplay = vi.fn(async () => { h.startLocalSession(); h.advance(50) })

    await h.handle({ type: 'command', action: 'start_session', jobId: 'job-8' })

    expect(h.startSession).toHaveBeenCalledTimes(0)
    expect(h.deps.sleep).not.toHaveBeenCalled()
    expect(h.stamps()).toEqual(['job-8', undefined])
    expect(h.activeJobId()).toBeUndefined()
    expect(h.send).toHaveBeenCalledOnce()
    expect(h.send).toHaveBeenLastCalledWith({ type: 'ack', jobId: 'job-8', ok: false, errorMessage: LOCAL_ABORT })
  })

  it('Test 9: a session_start that came BEFORE the command arrived does not cancel it', async () => {
    const h = harness([busy, { isSuccessful: true, rawResponse: 'ok' }])
    h.startLocalSession()

    await h.handle({ type: 'command', action: 'start_session', jobId: 'job-9' })

    expect(h.startSession).toHaveBeenCalledTimes(2)
    expect(h.activeJobId()).toBe('job-9')
    expect(h.send).toHaveBeenCalledOnce()
    expect(h.send).toHaveBeenCalledWith({ type: 'ack', jobId: 'job-9', ok: true, errorMessage: '' })
  })

  it('Test 9b (idempotency): the generation is re-snapshotted per command, so an old cancel cannot cancel the next command', async () => {
    const h = harness([{ isSuccessful: true, rawResponse: 'ok' }])
    const failingClose = vi.fn(async () => { h.startLocalSession() })
    h.deps.closeDisplay = failingClose
    await h.handle({ type: 'command', action: 'start_session', jobId: 'job-9b' })
    expect(h.startSession).toHaveBeenCalledTimes(0)

    // The same job is dispatched again; nothing local happens this time.
    h.deps.closeDisplay = vi.fn(async () => {})
    await h.handle({ type: 'command', action: 'start_session', jobId: 'job-9b' })

    expect(h.startSession).toHaveBeenCalledTimes(1)
    expect(h.activeJobId()).toBe('job-9b')
    expect(h.send).toHaveBeenLastCalledWith({ type: 'ack', jobId: 'job-9b', ok: true, errorMessage: '' })
  })

  it('Test 9c (control): a session_start fired by dslrBooth for THIS command, during a successful startSession, is not a cancel', async () => {
    // 11-06 measured dslrBooth's own session_start reaching the Agent 28ms
    // before startSession() resolved. The loop only looks again after a busy
    // answer, so a success is acked as a success.
    const h = harness([{ isSuccessful: true, rawResponse: 'ok' }])
    h.onStartSessionCall(1, () => h.startLocalSession())

    await h.handle({ type: 'command', action: 'start_session', jobId: 'job-9c' })

    expect(h.startSession).toHaveBeenCalledTimes(1)
    expect(h.activeJobId()).toBe('job-9c')
    expect(h.send).toHaveBeenCalledWith({ type: 'ack', jobId: 'job-9c', ok: true, errorMessage: '' })
  })

  it('Test 10: the fake sleep advances now — a never-ready booth ends at the retry deadline with an ack, not at a timeout', async () => {
    const h = harness([busy, busy, busy, busy, busy, busy])
    await h.handle({ type: 'command', action: 'start_session', jobId: 'job-10' })
    // readyRetryTotalMs is 4000 and readyPollMs 2000: three attempts, two sleeps.
    expect(h.startSession).toHaveBeenCalledTimes(3)
    expect(h.deps.sleep).toHaveBeenCalledTimes(2)
    expect(h.send).toHaveBeenLastCalledWith(expect.objectContaining({ ok: false, errorMessage: 'The booth is not on the start screen' }))
  })
})

describe('start_session concurrency and shutdown', () => {
  const busy = { isSuccessful: false, errorMessage: 'The booth is not on the start screen' }

  it('naks a second start_session while the first is in flight and keeps the first jobId', async () => {
    const h = harness([{ isSuccessful: true, rawResponse: 'ok' }])
    const first = h.handle({ type: 'command', action: 'start_session', jobId: 'job-A' })
    await h.handle({ type: 'command', action: 'start_session', jobId: 'job-B' })
    await first
    expect(h.send).toHaveBeenCalledWith({ type: 'ack', jobId: 'job-B', ok: false, errorMessage: 'busy: a start_session is already in progress' })
    expect(h.send).toHaveBeenCalledWith({ type: 'ack', jobId: 'job-A', ok: true, errorMessage: '' })
    expect(h.startSession).toHaveBeenCalledOnce()
    expect(h.stamps()).toEqual(['job-A'])
    expect(h.activeJobId()).toBe('job-A')
  })

  it('releases the guard once the command finishes', async () => {
    const h = harness([{ isSuccessful: true, rawResponse: 'ok' }, { isSuccessful: true, rawResponse: 'ok' }])
    await h.handle({ type: 'command', action: 'start_session', jobId: 'job-A' })
    await h.handle({ type: 'command', action: 'start_session', jobId: 'job-C' })
    expect(h.startSession).toHaveBeenCalledTimes(2)
    expect(h.activeJobId()).toBe('job-C')
  })

  it('stops polling the booth once the Agent is stopped or disconnected during the wait', async () => {
    const h = harness([busy, busy, busy])
    h.deps.sleep = vi.fn(async (ms: number) => { h.advance(ms); h.stop() })
    await h.handle({ type: 'command', action: 'start_session', jobId: 'job-S' })
    expect(h.startSession).toHaveBeenCalledOnce()
    expect(h.activeJobId()).toBeUndefined()
  })

  it('stops polling after a drop-and-reconnect during the wait, even though the socket is connected again', async () => {
    const h = harness([busy, busy, busy])
    h.deps.sleep = vi.fn(async (ms: number) => { h.advance(ms); h.reconnect() })
    await h.handle({ type: 'command', action: 'start_session', jobId: 'job-R' })
    expect(h.startSession).toHaveBeenCalledOnce()
    expect(h.activeJobId()).toBeUndefined()
  })

  it('does not call the booth at all when the connection changed before the first attempt', async () => {
    const h = harness([busy])
    h.deps.closeDisplay = vi.fn(async () => { h.reconnect() })
    await h.handle({ type: 'command', action: 'start_session', jobId: 'job-P' })
    expect(h.startSession).not.toHaveBeenCalled()
    expect(h.activeJobId()).toBeUndefined()
  })
})
