import { describe, expect, it, vi } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import type { AgentHandle } from '../src/agent'
import type { Logger } from '../src/logging/logger'
import { createConfigStore, type SecretEncryptor } from '../src/electron/configStore'
import { createIpcHandlers } from '../src/electron/ipcHandlers'

// agent:start can be invoked twice at once (launch auto-start + a Start
// click). The second call must not build a second Agent — two Agents bind
// the same trigger port and dial two sockets.

const logger = {
  info: () => {},
  warn: () => {},
  error: () => {},
  debug: () => {},
  level: 'info',
  transports: [],
} as unknown as Logger

const encryptor: SecretEncryptor = {
  isAvailable: () => true,
  encrypt: (p: string) => `enc:${p}`,
  decrypt: (c: string) => c.slice(4),
}

function makeFakeAgent(startResult: boolean): AgentHandle {
  let running = false
  return {
    start: vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 10))
      running = startResult
    }),
    stop: vi.fn(async () => {
      running = false
    }),
    isRunning: () => running,
    getLastError: () => (running ? null : 'bind failed'),
    getStatus: () => ({ running }) as never,
    onStatus: () => () => {},
    live: {} as never,
  } as unknown as AgentHandle
}

function setup(startResults: boolean[]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-start-inflight-'))
  const store = createConfigStore({ filePath: path.join(dir, 'config.json'), encryptor, logger })
  store.applyPatch({
    extensionServiceWsUrl: 'ws://service.test:3002/agent',
    extensionServiceWsToken: 'token',
    dslrBoothPassword: 'password',
  })
  let agent: AgentHandle | null = null
  const built: AgentHandle[] = []
  const createAgent = vi.fn(() => {
    const a = makeFakeAgent(startResults[built.length] ?? true)
    built.push(a)
    return a
  })
  const handlers = createIpcHandlers({
    store,
    logger,
    getAgent: () => agent,
    setAgent: (next) => {
      agent = next
    },
    createAgent,
    pushStatus: () => {},
  })
  return { handlers, createAgent, built }
}

describe('agent:start in flight', () => {
  it('two concurrent starts build exactly one Agent and share the result', async () => {
    const { handlers, createAgent } = setup([true])
    const [a, b] = await Promise.all([handlers['agent:start'](), handlers['agent:start']()])
    expect(createAgent).toHaveBeenCalledTimes(1)
    expect(a).toEqual({ ok: true })
    expect(b).toEqual({ ok: true })
  })

  it('stops a previous Agent that failed to start before building a new one', async () => {
    const { handlers, createAgent, built } = setup([false, true])
    expect(await handlers['agent:start']()).toMatchObject({ ok: false })
    expect(await handlers['agent:start']()).toEqual({ ok: true })
    expect(createAgent).toHaveBeenCalledTimes(2)
    expect(built[0].stop).toHaveBeenCalledTimes(1)
  })
})
