import { randomUUID } from 'crypto';
import type { LocalStore } from '../../src/state/localStore';

/** A CMS event linked to a fresh ets code and already open, so a webhook carrying that event_code gets a job. */
export function openWebhookEvent(store: LocalStore): string {
  const code = `wh-${randomUUID()}`;
  const event = store.createEvent({ name: code });
  store.linkEventToEts(event.id, code);
  store.openEvent(event.id, Date.now() - 60_000);
  return code;
}
