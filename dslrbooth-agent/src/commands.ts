import type { Logger } from './logging/logger'
import type { DslrBoothClient } from './dslrbooth/client'
import type { AgentDisplayState } from './triggers/server'

/**
 * The `command` branch: the ONLY place the Agent calls the dslrBooth Local
 * API, moved here verbatim from `index.ts` (plan 10-01) so it can be driven
 * by a test. `index.ts` used to build its whole world inside `main()` and
 * bind servers on import, which made this branch unreachable from vitest —
 * exactly the reason `src/agentMessages.ts` split its own branches out first
 * (plan 08-04). This module is that same move applied to the one branch that
 * module's header explicitly left behind.
 *
 * AGT-02 and AGT-03 pin this branch's behaviour (the ack shapes, the log
 * lines, the close-display-then-call-API order). Nothing about the body
 * changed in this move — only where it lives and how the active jobId is
 * threaded through.
 */

export interface CommandMessage {
  type: string
  [key: string]: unknown
}

export interface CommandDeps {
  dslrBooth: DslrBoothClient
  logger: Logger
  send(msg: unknown): void
  updateDisplay(patch: Partial<AgentDisplayState>): void
  closeDisplay(): Promise<void>
  /**
   * The active jobId lives in the factory (`src/agent.ts`), not here — this
   * handler is a pure message-to-API translator, and the factory is what the
   * trigger-forwarding path also needs to read the same jobId from.
   */
  setActiveJobId(jobId: string | undefined): void
  /**
   * AGT-08: a monotonic count of local `session_start` triggers observed by the
   * Agent, incremented synchronously the moment one arrives. The handler only
   * ever compares two readings of it for equality; it never reads a clock to
   * decide whether a local session happened.
   */
  getLocalSessionGeneration(): number
  /**
   * Changes on every stop and every socket status change, so a reading taken
   * when the command arrived detects a drop even after a quick reconnect: the
   * server has requeued that dispatch by then, so the loop must stop polling.
   */
  getConnectionGeneration(): number
  readyPollMs: number
  readyRetryTotalMs: number
  now?(): number
  sleep?(ms: number): Promise<void>
}

/**
 * Consumes `command` messages and returns `false` for everything else — the
 * same shape `createServiceMessageHandler` in `agentMessages.ts` already
 * uses, so the two handlers compose the same way in the factory's message
 * dispatch.
 */
// The server's no-retry NAK policy keys on these exact strings and imports
// them in its tests (mirror-request/test/queue-nak-backoff.test.ts).
export const NAK_START_IN_FLIGHT = 'busy: a start_session is already in progress'
export const NAK_LOCAL_SESSION_STARTED = 'a local session started while waiting for the start screen'
export const NAK_AGENT_INACTIVE = 'agent stopped or disconnected while waiting for the start screen'

export function createCommandHandler(deps: CommandDeps): (msg: CommandMessage) => Promise<boolean> {
  // One start_session at a time: a second one would overwrite activeJobId and
  // race the first on the same booth.
  let inFlight = false
  return async function handle(msg: CommandMessage): Promise<boolean> {
    if (msg.type !== 'command') return false

    const jobId = msg.jobId as string | undefined
    const action = msg.action as string | undefined
    const mode = (msg.mode as string | undefined) || 'print'

    if (action !== 'start_session') {
      deps.logger.warn(`Unknown command action: ${action}`)
      deps.send({ type: 'ack', jobId, ok: false, errorMessage: `Unknown action: ${action}` })
      return true
    }

    deps.logger.info(`Command received: start_session (mode=${mode}, jobId=${jobId || 'unknown'})`)

    if (inFlight) {
      const errorMessage = NAK_START_IN_FLIGHT
      deps.logger.warn(errorMessage)
      deps.send({ type: 'ack', jobId, ok: false, errorMessage })
      return true
    }
    inFlight = true
    try {
      return await startSession(jobId, mode)
    } finally {
      inFlight = false
    }
  }

  async function startSession(jobId: string | undefined, mode: string): Promise<true> {

    // AGT-08 (P12-LOCAL-START-EQUALITY): snapshot the local-session generation
    // HERE, on entry to the validated start_session branch and BEFORE the first
    // await. Any `session_start` the Agent sees after this line, whenever it
    // lands, bumps the counter and cancels this command.
    //
    // Why a counter and not `>=` on timestamps (12-VERIFICATION.md:105-107
    // recommends exactly this): `>=` cannot tell "same millisecond BEFORE the
    // command arrived" from "same millisecond AFTER", so it trades a missed
    // cancel for a wrongful one; and it does not close the second hole at all,
    // because the arrival time used to be read AFTER `await closeDisplay()`. A
    // local session that started while the display window was closing had a
    // timestamp EARLIER than that reading and slipped past both `>` and `>=`.
    // Snapshotting before the await is what catches it, so this line must stay
    // above `closeDisplay()`.
    const connectionAtEntry = deps.getConnectionGeneration()
    const connectionChanged = (): boolean => deps.getConnectionGeneration() !== connectionAtEntry
    const generationAtEntry = deps.getLocalSessionGeneration()
    const localSessionStartedSince = (): boolean => deps.getLocalSessionGeneration() !== generationAtEntry
    const abortForLocalSession = (): true => {
      deps.setActiveJobId(undefined)
      const errorMessage = NAK_LOCAL_SESSION_STARTED
      deps.logger.warn(errorMessage)
      deps.send({ type: 'ack', jobId, ok: false, errorMessage })
      return true
    }
    const abortForInactive = (): true => {
      deps.setActiveJobId(undefined)
      const errorMessage = NAK_AGENT_INACTIVE
      deps.logger.warn(errorMessage)
      deps.send({ type: 'ack', jobId, ok: false, errorMessage })
      return true
    }

    await deps.closeDisplay()

    // 11-06: stamp the id BEFORE calling the API that can make dslrBooth
    // fire session_start, not after awaiting it. Measured live, 2026-08-18
    // 11:22:53: dslrBooth's own trigger reached the Agent's trigger
    // listener 20ms after this command was received -- 28ms BEFORE
    // startSession()'s promise resolved. Every session_start forwarded in
    // that window used to carry activeJobId === undefined, and the
    // Extension Service (mirror-request 11-06) had no way to know whose
    // session_start it was. Stamping here closes the window at its source;
    // the server-side fallback is defense in depth, not a substitute.
    deps.setActiveJobId(jobId)
    // `arrivedAt` is now only the origin of the retry deadline below; no
    // cancellation decision compares two timestamps.
    const arrivedAt = (deps.now ?? Date.now)()
    const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
    // A local session that began while the display window was closing must stop
    // the command BEFORE it touches the booth, not after one wasted call.
    if (localSessionStartedSince()) return abortForLocalSession()
    if (connectionChanged()) return abortForInactive()
    let result = await deps.dslrBooth.startSession(mode)

    while (!result.isSuccessful && /not on the start screen/i.test(result.errorMessage ?? '')) {
      if (localSessionStartedSince()) return abortForLocalSession()
      if ((deps.now ?? Date.now)() - arrivedAt + deps.readyPollMs > deps.readyRetryTotalMs) break
      await sleep(deps.readyPollMs)
      // WR-04: the sleep is the longest window in this loop. The check at the top
      // of the iteration only sees what happened BEFORE the wait, so without this
      // one a walk-up guest who presses start during the wait still earns one
      // more command to the booth. It reads the same generation counter AGT-08
      // builds in agent.ts, so it is not a second mechanism.
      if (localSessionStartedSince()) return abortForLocalSession()
      if (connectionChanged()) return abortForInactive()
      result = await deps.dslrBooth.startSession(mode)
    }

    if (result.isSuccessful) {
      deps.updateDisplay({ phase: 'busy', endsAt: null })
      deps.logger.info(`dslrBooth API success: ${result.rawResponse}`)
      deps.send({ type: 'ack', jobId, ok: true, errorMessage: '' })
    } else {
      // A failed start never actually opened a dslrBooth session for this
      // jobId -- leaving activeJobId stamped would misattribute whatever
      // trigger fires next (a stray local session_start, or the operator's
      // own retry) to a job the booth never started.
      deps.setActiveJobId(undefined)
      deps.logger.error(`dslrBooth API failed: ${result.errorMessage}`)
      deps.send({ type: 'ack', jobId, ok: false, errorMessage: result.errorMessage })
    }
    return true
  }
}
