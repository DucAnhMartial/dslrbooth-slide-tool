import 'dotenv/config';
import { getConfig } from './config';
import { getStore } from './state/localStore';
import { labelLogger } from './logging/logger';
import { registerLogLevelSignalHandler } from './ops/logLevelControl';
import { DBPoller } from './ingestion/dbPoller';
import { createEtsEventCatalog } from './ingestion/etsEventCatalog';
import { createViewHealthProbe } from './ops/viewHealthProbe';
import { BoothRuntime, defaultBoothQueue, legacyTokenDrifted } from './booth/boothRuntime';
import { AgentServer } from './agent/agentServer';
import { createNotificationService } from './notifications/notificationService';
import { DisplayServer } from './display/displayServer';
import { createPhotoImageSweeper, PHOTO_SWEEP_RESOLVE_TIMEOUT_MS } from './photos/photoImageSweeper';
import { PHOTO_ROUTE_PREFIX } from './photos/photoAssetStore';
import { createApp } from './app';
import { createQueueService } from './queue/queueService';

const config = getConfig();
const log = labelLogger('server');
// SC-5's "without a redeploy" half (07-02-PLAN.md): registered once, at
// startup, before the express app is built. SIGHUP reloads LOG_LEVEL from
// .env in place — see src/ops/logLevelControl.ts for why SIGHUP and not
// SIGUSR2.
registerLogLevelSignalHandler();

const store = getStore();
// Multi-event: the Agent's token names its booth. The existing install keeps
// connecting with AGENT_WS_TOKEN as booth 'default', created here before the
// AgentServer can accept a connection.
store.ensureDefaultBooth(config.AGENT_WS_TOKEN);
if (legacyTokenDrifted(store, config.AGENT_WS_TOKEN)) {
  log.warn("AGENT_WS_TOKEN changed but booth 'default' still uses its first token; rotate it in CMS → Booth");
}
const agentServer = new AgentServer({
  store,
  resolveBooth: (token) => store.findBoothByToken(token)?.id,
  onBoothSeen: (boothId, now) => store.touchBooth(boothId, now),
});
const notifier = createNotificationService();
// One QueueService per booth attached to an event (src/booth/boothRuntime.ts).
const runtime = new BoothRuntime({ store, agentServer, notifier });
// Interim, until Tasks 8-12: the single-queue readers see booth 'default'.
const queue = defaultBoothQueue(runtime);
// Multi-event §5.5: each screen follows the event in its `?event=`; none or unknown is refused.
const displayServer = new DisplayServer(queue, agentServer, store, {
  requireEvent: true,
  resolveEvent: (eventId) => runtime.forEvent(eventId),
});

// PHO-04: retries the image resolution that lost its first 4 s race. It is
// handed QueueService.resolveAndStorePhotoImage, the method the capture path
// itself calls, so the sweep and the first attempt cannot drift apart; and it
// is handed the route prefix by parameter rather than re-spelling it, so the
// "is this image_url already local?" test cannot drift from the route either.
// resolveAndStorePhotoImage is jobId-keyed and scope-free, so a QueueService on
// the root store resolves a job of any event, booth or not. Used ONLY for this:
// never started and bound to no channel, so it dispatches nothing.
const photoResolver = createQueueService(undefined, undefined, store);
const photoSweeper = createPhotoImageSweeper({
  store,
  resolveAndStore: (jobId, shareUrl, opts) => photoResolver.resolveAndStorePhotoImage(jobId, shareUrl, opts),
  localPrefix: PHOTO_ROUTE_PREFIX,
  intervalMs: config.PHOTO_SWEEP_INTERVAL_MS,
  limit: config.PHOTO_SWEEP_LIMIT,
  minAgeMs: config.PHOTO_SWEEP_MIN_AGE_MS,
  lookbackMs: config.PHOTO_SWEEP_LOOKBACK_MS,
  resolveTimeoutMs: PHOTO_SWEEP_RESOLVE_TIMEOUT_MS,
});

// The poller is built BEFORE createApp (it used to follow it) because /health
// reads its status (OBS-04). Constructing a DBPoller has no side effect - it
// only stores its arguments; the pool and the timer start in poller.start(),
// still inside the listen callback below - so the reorder changes nothing else.
const dbConfig = {
  host: config.DB_HOST,
  port: config.DB_PORT,
  database: config.DB_NAME,
  user: config.DB_USER,
  password: config.DB_PASSWORD,
};
const poller = new DBPoller(config.DB_POLL_INTERVAL_MS, config.DB_POLL_BATCH_SIZE, store, dbConfig);

// Every route, middleware and mount order this service serves lives in
// src/app.ts (plan 08-06). It was moved out of this file so the readiness
// probe could drive the shipped wiring rather than a hand-assembled copy of
// it — see that file's header for why that mattered before D-06's cutover.
// This call is unconditional, exactly as the inline construction was: there is
// no `require.main` guard and no branch that could leave a started process
// serving nothing.
const app = createApp({
  config, store, runtime, queue, agentServer, poller, requireDisplayEvent: true,
  etsEvents: createEtsEventCatalog(dbConfig),
});

// D-09: a broken registrations VIEW never blocks startup or the process —
// probe.start() runs its first cycle detached, inside the app.listen
// callback below, same as poller.start().
const probe = createViewHealthProbe(store);

const server = app.listen(config.PORT, config.HOST, () => {
  log.info(`Extension Service ready on ${config.HOST}:${config.PORT}`);
  log.info(
    `Log level started at "${config.LOG_LEVEL}" — send SIGHUP to reload LOG_LEVEL from .env without a restart`
  );
  poller.start();
  probe.start();
  // Recovers and starts every booth's queue, and registers its channel
  // handlers, before agentServer.start() below lets any Agent in.
  runtime.start();
  notifier.start();
  photoSweeper.start();
  agentServer.start(server);
  displayServer.start(server);
});

function shutdown(code: number): void {
  log.info('Shutting down');
  poller.stop();
  probe.stop();
  runtime.stop();
  notifier.stop();
  photoSweeper.stop();
  agentServer.stop();
  displayServer.stop();
  // Store last: in-flight HTTP requests may still write until server.close drains them.
  server.close(() => {
    store.close();
    process.exit(code);
  });
}

process.on('SIGTERM', () => shutdown(0));
process.on('SIGINT', () => shutdown(0));

// K14/D5: a throw in a timer (tick() on SQLITE_FULL, say) would otherwise kill
// the process mid-write; stop cleanly and let PM2 restart it. The timer forces
// the exit if server.close() never drains (keep-alive sockets).
let crashing = false;
function crash(kind: string, err: unknown): void {
  log.error(`${kind}: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  if (crashing) return;
  crashing = true;
  setTimeout(() => process.exit(1), 5000).unref();
  try {
    shutdown(1);
  } catch {
    process.exit(1);
  }
}
process.on('uncaughtException', (err) => crash('uncaughtException', err));
process.on('unhandledRejection', (reason) => crash('unhandledRejection', reason));
