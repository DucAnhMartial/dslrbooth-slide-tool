---
status: issues_found
files_reviewed: 19
findings:
  blocker: 2
  warning: 1
  total: 3
---

# Phase 12 Code Review

## Findings

### BLOCKER: The service acknowledges an event before it has been applied

**Evidence:** `mirror-request/src/agent/agentServer.ts:140` sends `event_ack` at line 143, persists the replay marker at line 144, and only invokes the queue event handler at line 149.

The acknowledgement tells the Agent to permanently remove the event from its outbox, but it is sent before the business handler runs. A process crash, synchronous handler exception, or database failure after line 143 loses the event permanently: the Agent has received its ack and will not replay it. Even if the ack is moved after `markAgentEventSeen`, the current ordering still records the event as seen before its queue effects, so a crash between lines 144 and 149 makes every replay get discarded as a duplicate.

This defeats the phase's durability goal for exactly the restart/failure window the outbox is intended to cover. The replay marker and event effects need a coordinated success boundary, and the ack must only be emitted after that boundary. The current test (`mirror-request/test/agent-event-replay.test.ts`) proves duplicate suppression but does not exercise a handler failure or crash-before-apply path.

### BLOCKER: Event IDs can collide across Agent restarts and silently discard a new event

**Evidence:** `dslrbooth-agent/src/agent.ts:72` initializes `eventSequence` to zero on every process start, while `dslrbooth-agent/src/agent.ts:212` builds the durable identity solely as ``${timestamp}-${eventSequence++}``.

If the Agent restarts and produces its first event in the same millisecond as an event from the previous process, both events have the same identity. This is especially plausible around automated crash/restart handling, which is the scenario this feature targets. The service's persistent `agent_event_replay` primary key then treats the new event as an old delivery, acknowledges it, and returns without invoking the handler. A legitimate `session_start`, `session_end`, or `file_upload` can therefore be silently lost.

Use an identity containing a process-unique/random component (for example `crypto.randomUUID()`), or persist a monotonic producer identity/sequence. No reviewed test restarts the producer and checks uniqueness across process lifetimes.

### WARNING: A local session starting in the command-arrival millisecond is not detected

**Evidence:** `dslrbooth-agent/src/commands.ts:78` records `arrivedAt` with millisecond precision, and `dslrbooth-agent/src/commands.ts:84` only detects a local start when `localStartAt > arrivedAt`. The trigger timestamp in `dslrbooth-agent/src/agent.ts:203` uses the same millisecond-resolution clock.

A local `session_start` that arrives later in the same millisecond compares equal and is missed. The retry loop can then continue issuing `startSession()` calls while the local session is active, and `activeJobId` remains stamped with the queued job, so subsequent local triggers can be attributed to the wrong guest. The comparison should include equality when the stored value was captured after command handling began, or the code should use an explicit generation/counter rather than timestamps. The retry tests do not cover equal timestamps.

## Review Notes

The remaining reviewed changes were inspected at standard depth for correctness, security, error handling, and TypeScript boundary issues. No additional evidence-backed BLOCKER or WARNING findings were identified.
