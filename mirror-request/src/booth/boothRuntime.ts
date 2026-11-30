import type { AgentChannel } from '../agent/agentServer';
import { readAgentConfigForAgent } from '../agent/agentConfigContract';
import { getConfig } from '../config';
import { labelLogger } from '../logging/logger';
import type { LocalStore } from '../state/localStore';
import { createQueueService, PENDING_PRINT_EXPIRY_MS, type QueueService } from '../queue/queueService';

const log = labelLogger('booth-runtime');

/** How often refresh() runs on its own: finishes drains and picks up booths/events changed elsewhere. */
const REFRESH_INTERVAL_MS = 1_000;

/**
 * How long a stopped (booth, event) queue still takes that booth's late frames
 * for its jobs. The larger of the pending-print expiry (600 s, the window the
 * queue itself keeps a slot open for its print upload) and the retake grace
 * (seconds): every slot the drained session opened has expired by then, and no
 * new one can open since the retired queue no longer dispatches.
 */
const LATE_WINDOW_MS = Math.max(PENDING_PRINT_EXPIRY_MS, getConfig().RETAKE_GRACE_MS);

/** The frames that legitimately trail a finished session (QueueService onFileUpload/onPrintComposite). */
const LATE_EVENT_TYPES = new Set(['file_upload', 'printing']);

export interface BoothRuntimeEntry {
  boothId: string;
  eventId: string;
  queue: QueueService;
  channel: AgentChannel;
  store: LocalStore;
}

type AckHandler = Parameters<AgentChannel['registerAckHandler']>[0];
type EventHandler = Parameters<AgentChannel['registerEventHandler']>[0];
type Entry = BoothRuntimeEntry & { draining: boolean; handlers: { ack?: AckHandler; event?: EventHandler } };
type Retired = { queue: QueueService; eventId: string; until: number };

type Notifier = { sendPhotoLink: (jid: string, url: string) => Promise<void> };

/**
 * Multi-event §5.4: one QueueService per booth attached to an event, each on
 * that booth's scoped store and its own Agent channel, and at most ONE per
 * event (scoped reads such as getInFlightJobs are per event, so two queues on
 * one event would requeue or adopt each other's guests). A booth whose event
 * is closed keeps its queue but calls nobody. A booth detached (or re-attached
 * elsewhere) mid-session drains: no new guest, the old queue finishes the
 * session, and only once the booth is IDLE is it stopped and the next event's
 * queue built, so the new queue never sees the old current_job_id. The stopped
 * queue stays retired for LATE_WINDOW_MS to take that booth's late print
 * upload, printing and acks for its event's jobs.
 */
export class BoothRuntime {
  private entries = new Map<string, Entry>();
  private retired = new Map<string, Retired[]>();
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
    for (const entry of this.entries.values()) {
      entry.queue.stop();
      entry.channel.clearHandlers();
    }
    this.entries.clear();
    for (const boothId of this.retired.keys()) this.deps.agentServer.channel(boothId).clearHandlers();
    this.retired.clear();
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
      if (entry.eventId === (target.get(boothId) ?? null)) {
        // Moved back before the drain ended: it serves this event again (paused below by open state).
        entry.draining = false;
        continue;
      }
      if (!entry.draining) {
        entry.draining = true;
        entry.queue.setDispatchPaused(true);
        log.info(`Booth ${boothId} left event ${entry.eventId}; draining its current session`);
      }
      if (entry.store.getBoothState() === 'IDLE') {
        this.retire(entry);
        log.info(`Booth ${boothId} drained; queue for event ${entry.eventId} stopped`);
      }
    }

    const now = Date.now();
    for (const [boothId, list] of [...this.retired]) {
      const kept = list.filter((r) => r.until > now);
      if (kept.length) {
        this.retired.set(boothId, kept);
        continue;
      }
      this.retired.delete(boothId);
      if (!this.entries.has(boothId)) agentServer.channel(boothId).clearHandlers();
    }

    // After a restart a booth may still be mid-session on the event it left: those drains build first.
    const wanted = booths
      .filter((b) => !this.entries.has(b.id))
      .map((b) => {
        const leftover = this.leftoverEvent(b.id, b.eventId);
        return { boothId: b.id, eventId: leftover ?? b.eventId, draining: leftover !== undefined };
      })
      .sort((x, y) => Number(y.draining) - Number(x.draining));
    for (const w of wanted) {
      // One queue per event: a later refresh builds it once the other booth's drain ends.
      if (!w.eventId || this.forEvent(w.eventId)) continue;
      try {
        this.build(w.boothId, w.eventId, w.draining);
      } catch (err) {
        log.error(`Booth ${w.boothId}: building the queue of event ${w.eventId} failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    for (const entry of this.entries.values()) {
      if (!entry.draining) entry.queue.setDispatchPaused(!open.has(entry.eventId));
    }
  }

  forEvent(eventId: string): BoothRuntimeEntry | undefined {
    return [...this.entries.values()].find((e) => e.eventId === eventId);
  }

  forJob(jobId: string): BoothRuntimeEntry | undefined {
    const eventId = this.deps.store.getJob(jobId)?.event_id;
    return eventId ? this.forEvent(eventId) : undefined;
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
    const handlers: Entry['handlers'] = {};
    // The queue's ack/event handlers land in `handlers`; the booth's router (bindRouter) calls them.
    const queueChannel: AgentChannel = {
      sendCommand: (payload, onWriteFailed) => channel.sendCommand(payload, onWriteFailed),
      sendEvent: (payload) => channel.sendEvent(payload),
      isAgentOnline: () => channel.isAgentOnline(),
      registerAckHandler: (fn) => { handlers.ack = fn; },
      registerEventHandler: (fn) => { handlers.event = fn; },
      registerDisconnectHandler: (fn) => channel.registerDisconnectHandler(fn),
      registerConfigRequestHandler: (fn) => channel.registerConfigRequestHandler(fn),
      clearHandlers: () => channel.clearHandlers(),
      disconnect: (code) => channel.disconnect(code),
    };
    const queue = createQueueService(queueChannel, this.deps.notifier, store);
    try {
      queue.recover();
    } catch (err) {
      log.warn(`Booth ${boothId} recovery failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    queue.setDispatchPaused(draining);
    queue.start();
    const entry: Entry = { boothId, eventId, queue, channel, store, draining, handlers };
    this.entries.set(boothId, entry);
    // Serving this event again: the live queue takes its frames, not a retired one.
    this.retired.set(boothId, (this.retired.get(boothId) ?? []).filter((r) => r.eventId !== eventId));
    this.bindRouter(boothId);
    log.info(`Booth ${boothId} runs the queue of event ${eventId}${draining ? ' (draining)' : ''}`);
    return entry;
  }

  private retire(entry: Entry): void {
    entry.queue.stop();
    this.entries.delete(entry.boothId);
    const list = (this.retired.get(entry.boothId) ?? []).filter((r) => r.eventId !== entry.eventId);
    list.push({ queue: entry.queue, eventId: entry.eventId, until: Date.now() + LATE_WINDOW_MS });
    this.retired.set(entry.boothId, list);
    entry.channel.registerDisconnectHandler(() => {}); // a retired queue no longer owns the link
    this.bindRouter(entry.boothId);
  }

  /**
   * §5.3: one booth's frames reach only that booth's queues. A frame with no
   * jobId, or for a job of the live queue's event, goes to the live queue; a
   * late ack, file_upload or printing for a job of a retired event goes to
   * that retired queue; anything else is declined (false), so AgentServer
   * neither marks it seen nor event_acks it and it stays in the Agent's outbox.
   */
  private bindRouter(boothId: string): void {
    const channel = this.deps.agentServer.channel(boothId);
    const jobEvent = (jobId: string): string | undefined => this.deps.store.getJob(jobId)?.event_id ?? undefined;
    const retiredFor = (jobId: string): QueueService | undefined => {
      const eventId = jobEvent(jobId);
      return this.retired.get(boothId)?.find((r) => r.eventId === eventId && r.until > Date.now())?.queue;
    };
    channel.registerAckHandler((jobId, ok, err) => {
      const live = this.entries.get(boothId);
      if (live?.handlers.ack && jobEvent(jobId) === live.eventId) return live.handlers.ack(jobId, ok, err);
      const late = retiredFor(jobId);
      if (late) return late.onAgentAck(jobId, ok, err);
      log.warn(`Booth ${boothId}: dropped ack for job ${jobId}, not a job of its event`);
    });
    channel.registerEventHandler((type, jobId, payload, meta) => {
      const live = this.entries.get(boothId);
      if (live?.handlers.event && (jobId === undefined || jobEvent(jobId) === live.eventId)) {
        return live.handlers.event(type, jobId, payload, meta);
      }
      const late = jobId !== undefined && LATE_EVENT_TYPES.has(type) ? retiredFor(jobId) : undefined;
      if (late) {
        late.onAgentEvent(type, jobId, payload, meta);
        return true;
      }
      log.warn(`Booth ${boothId}: left ${type} for job ${jobId ?? 'none'} unhandled, not a job of its event`);
      return false;
    });
  }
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
