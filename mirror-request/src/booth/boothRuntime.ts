import type { AgentChannel } from '../agent/agentServer';
import { readAgentConfigForAgent } from '../agent/agentConfigContract';
import { labelLogger } from '../logging/logger';
import type { LocalStore } from '../state/localStore';
import { createQueueService, type QueueService } from '../queue/queueService';

const log = labelLogger('booth-runtime');

/** How often refresh() runs on its own: finishes drains and picks up booths/events changed elsewhere. */
const REFRESH_INTERVAL_MS = 1_000;

export interface BoothRuntimeEntry {
  boothId: string;
  eventId: string;
  queue: QueueService;
  channel: AgentChannel;
  store: LocalStore;
}

type Entry = BoothRuntimeEntry & { draining: boolean };

type Notifier = { sendPhotoLink: (jid: string, url: string) => Promise<void> };

/**
 * Multi-event §5.4: one QueueService per booth attached to an event, each on
 * that booth's scoped store and its own Agent channel. A booth whose event is
 * closed keeps its queue but calls nobody. A booth detached (or re-attached
 * elsewhere) mid-session drains: no new guest, the old queue finishes the
 * session, and only once the booth is IDLE is it stopped and the next event's
 * queue built, so the new queue never sees the old current_job_id.
 */
export class BoothRuntime {
  private entries = new Map<string, Entry>();
  private timer: NodeJS.Timeout | null = null;

  constructor(private deps: {
    store: LocalStore;
    agentServer: { channel(boothId: string): AgentChannel };
    notifier?: Notifier;
  }) {}

  /** Builds every booth's runtime; call before the AgentServer accepts connections. */
  start(): void {
    this.refresh();
    if (this.timer) return;
    this.timer = setInterval(() => {
      try {
        this.refresh();
      } catch (err) {
        log.warn(`refresh failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }, REFRESH_INTERVAL_MS);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const entry of [...this.entries.values()]) this.stopEntry(entry);
  }

  /** Re-reads booths and open events; call after any booth/event change from the CMS. */
  refresh(): void {
    const { store, agentServer } = this.deps;
    const booths = store.listBooths();
    const open = new Set(store.getOpenEvents().map((e) => e.id));
    const target = new Map(booths.map((b) => [b.id, b.eventId]));

    for (const b of booths) {
      // Config is per booth, attached or not: an unattached Agent still gets its own config.
      const configStore = store.forBooth(b.id, b.eventId);
      agentServer.channel(b.id).registerConfigRequestHandler(() => readAgentConfigForAgent(configStore));
    }

    for (const entry of [...this.entries.values()]) {
      const boothId = entry.boothId;
      if (entry.eventId === (target.get(boothId) ?? null)) continue;
      if (!entry.draining) {
        entry.draining = true;
        entry.queue.setDispatchPaused(true);
        log.info(`Booth ${boothId} left event ${entry.eventId}; draining its current session`);
      }
      if (entry.store.getBoothState() === 'IDLE') {
        this.stopEntry(entry);
        log.info(`Booth ${boothId} drained; queue for event ${entry.eventId} stopped`);
      }
    }

    for (const b of booths) {
      let entry = this.entries.get(b.id);
      if (!entry) {
        // After a restart a booth may still be mid-session on the event it left: drain that first.
        const leftover = this.leftoverEvent(b.id, b.eventId);
        if (leftover) entry = this.build(b.id, leftover, true);
        else if (b.eventId) entry = this.build(b.id, b.eventId, false);
      }
      if (entry && !entry.draining) entry.queue.setDispatchPaused(!open.has(entry.eventId));
    }
  }

  forEvent(eventId: string): BoothRuntimeEntry | undefined {
    const matches = [...this.entries.values()].filter((e) => e.eventId === eventId);
    return matches.find((e) => !e.draining) ?? matches[0];
  }

  forJob(jobId: string): BoothRuntimeEntry | undefined {
    const eventId = this.deps.store.getJob(jobId)?.event_id;
    if (!eventId) return undefined;
    // A draining booth still owns the job it is serving.
    return [...this.entries.values()].find((e) => e.eventId === eventId && e.store.getBoothCurrentJobId() === jobId)
      ?? this.forEvent(eventId);
  }

  all(): BoothRuntimeEntry[] {
    return [...this.entries.values()];
  }

  private leftoverEvent(boothId: string, eventId: string | null): string | undefined {
    const scoped = this.deps.store.forBooth(boothId, eventId);
    if (scoped.getBoothState() === 'IDLE') return undefined;
    const jobId = scoped.getBoothCurrentJobId();
    const jobEvent = jobId ? this.deps.store.getJob(jobId)?.event_id : undefined;
    return jobEvent && jobEvent !== eventId ? jobEvent : undefined;
  }

  private build(boothId: string, eventId: string, draining: boolean): Entry {
    const store = this.deps.store.forBooth(boothId, eventId);
    const channel = this.deps.agentServer.channel(boothId);
    const queue = createQueueService(guardChannel(channel, store, boothId, eventId), this.deps.notifier, store);
    try {
      queue.recover();
    } catch (err) {
      log.warn(`Booth ${boothId} recovery failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    queue.setDispatchPaused(draining);
    queue.start();
    const entry: Entry = { boothId, eventId, queue, channel, store, draining };
    this.entries.set(boothId, entry);
    log.info(`Booth ${boothId} runs the queue of event ${eventId}${draining ? ' (draining)' : ''}`);
    return entry;
  }

  private stopEntry(entry: Entry): void {
    entry.queue.stop();
    entry.channel.clearHandlers();
    this.entries.delete(entry.boothId);
  }
}

/**
 * §5.3: an ack/event carrying a jobId of another event never reaches this
 * booth's queue. Frames without a jobId are this booth's by the channel itself.
 */
function guardChannel(channel: AgentChannel, store: LocalStore, boothId: string, eventId: string): AgentChannel {
  const owns = (jobId: string, what: string): boolean => {
    if (store.getJob(jobId)?.event_id === eventId) return true;
    log.warn(`Booth ${boothId}: dropped ${what} for job ${jobId}, not a job of event ${eventId}`);
    return false;
  };
  return {
    sendCommand: (payload, onWriteFailed) => channel.sendCommand(payload, onWriteFailed),
    sendEvent: (payload) => channel.sendEvent(payload),
    isAgentOnline: () => channel.isAgentOnline(),
    registerAckHandler: (fn) => channel.registerAckHandler((jobId, ok, err) => {
      if (owns(jobId, 'ack')) fn(jobId, ok, err);
    }),
    registerEventHandler: (fn) => channel.registerEventHandler((type, jobId, payload, meta) => {
      if (jobId === undefined || owns(jobId, type)) fn(type, jobId, payload, meta);
    }),
    registerDisconnectHandler: (fn) => channel.registerDisconnectHandler(fn),
    registerConfigRequestHandler: (fn) => channel.registerConfigRequestHandler(fn),
    clearHandlers: () => channel.clearHandlers(),
  };
}

export type DefaultBoothQueue = Pick<
  QueueService,
  'getQueuePosition' | 'getQueueLength' | 'getAnnouncement' | 'getBoothFault' | 'getBoothStallInfo' | 'releaseForOperator'
>;

/**
 * shortcut: the status page, room screen, CMS booth release and /health still
 * read ONE queue, so they get booth 'default''s; Tasks 8-12 switch each to
 * runtime.forJob/forEvent and this goes away.
 */
export function defaultBoothQueue(runtime: BoothRuntime): DefaultBoothQueue {
  const q = (): QueueService | undefined => runtime.all().find((e) => e.boothId === 'default')?.queue;
  return {
    getQueuePosition: (jobId) => q()?.getQueuePosition(jobId),
    getQueueLength: () => q()?.getQueueLength() ?? 0,
    getAnnouncement: () => q()?.getAnnouncement() ?? null,
    getBoothFault: () => q()?.getBoothFault(),
    getBoothStallInfo: () => q()?.getBoothStallInfo() ?? null,
    releaseForOperator: (jobId) => q()?.releaseForOperator(jobId) ?? 'wrong_job',
  };
}

/** True when booth 'default' exists but AGENT_WS_TOKEN no longer opens it (the env was changed after the first boot). */
export function legacyTokenDrifted(store: LocalStore, legacyToken: string): boolean {
  if (!legacyToken || !store.listBooths().some((b) => b.id === 'default')) return false;
  return store.findBoothByToken(legacyToken)?.id !== 'default';
}
