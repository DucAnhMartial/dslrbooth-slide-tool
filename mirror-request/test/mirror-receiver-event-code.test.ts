import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID, createHmac } from 'crypto';
import express from 'express';
import request from 'supertest';
import { LocalStore } from '../src/state/localStore';
import { createMirrorReceiver } from '../src/ingestion/mirrorReceiver';
import { jsonWithRawBody } from '../src/ingestion/webhookAuth';
import logger from '../src/logging/logger';

const SECRET = 'test-webhook-secret';

describe('POST /on-register routes by event_code', () => {
  let dir: string;
  let store: LocalStore;
  let app: express.Express;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-webhook-event-'));
    store = new LocalStore(path.join(dir, 'test.sqlite'));
    app = express();
    app.use(jsonWithRawBody());
    app.use(createMirrorReceiver(store, [], { hmacSecret: SECRET, timestampSkewMs: 300_000, dedupWindowMs: 300_000 }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function post(payload: Record<string, unknown>) {
    const body = JSON.stringify(payload);
    const timestamp = String(Date.now());
    const webhookId = randomUUID();
    const signature = createHmac('sha256', SECRET).update(`${timestamp}.${webhookId}.${body}`).digest('hex');
    return request(app)
      .post('/on-register')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Timestamp', timestamp)
      .set('X-Webhook-Id', webhookId)
      .set('X-Webhook-Signature', signature)
      .send(body);
  }

  it('a signed payload with a linked open event code gets a job', async () => {
    const event = store.createEvent({ name: 'Gala' });
    store.linkEventToEts(event.id, 'EV-1');
    store.openEvent(event.id, Date.now() - 1000);

    const res = await post({ id: 'reg-1', name: 'Alice', event_code: ' EV-1 ' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ accepted: true, jobId: 'reg-1' });
    expect(store.getJob('reg-1')?.event_id).toBe(event.id);
    expect(store.getRegistration('reg-1')?.ets_event_code).toBe('EV-1');
  });

  it('a payload without event_code is stored, 202, no jobId', async () => {
    const warn = vi.spyOn(logger, 'warn');

    const res = await post({ id: 'reg-2', name: 'Bob Secret', email: 'bob@example.com' });

    expect(res.status).toBe(202);
    expect(res.body).toEqual({ accepted: true });
    expect(store.getRegistration('reg-2')).toBeDefined();
    expect(store.getJob('reg-2')).toBeUndefined();
    const lines = warn.mock.calls.map((c) => String(c[0])).join('\n');
    expect(lines).toContain('reg-2');
    expect(lines).not.toContain('Bob Secret');
    expect(lines).not.toContain('bob@example.com');
  });

  it('an unlinked code is stored, 202, no jobId', async () => {
    const res = await post({ id: 'reg-3', name: 'Carol', event_code: 'NOPE' });

    expect(res.status).toBe(202);
    expect(res.body).toEqual({ accepted: true });
    expect(store.getRegistration('reg-3')?.ets_event_code).toBe('NOPE');
    expect(store.getJob('reg-3')).toBeUndefined();
  });

  it('a linked but closed event code is stored, 202, no jobId', async () => {
    const event = store.createEvent({ name: 'Closed' });
    store.linkEventToEts(event.id, 'EV-C');

    const res = await post({ id: 'reg-4', name: 'Dan', event_code: 'EV-C' });

    expect(res.status).toBe(202);
    expect(res.body).toEqual({ accepted: true });
    expect(store.getJob('reg-4')).toBeUndefined();
  });

  it('a repeat of a stored no-job id is a duplicate and does not create a job', async () => {
    await post({ id: 'reg-5', name: 'Eve' });
    const event = store.createEvent({ name: 'Late' });
    store.linkEventToEts(event.id, 'EV-L');
    store.openEvent(event.id, Date.now() - 1000);

    const res = await post({ id: 'reg-5', name: 'Eve', event_code: 'EV-L' });

    expect(res.status).toBe(200);
    expect(res.body.duplicate).toBe(true);
    expect(res.body.jobId).toBeUndefined(); // no job exists, so none is echoed
    expect(store.getJob('reg-5')).toBeUndefined();
  });
});
