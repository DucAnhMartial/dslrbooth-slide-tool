import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'http';
import { NotificationService } from '../src/notifications/notificationService';
import { LocalStore } from '../src/state/localStore';
import { verifySignature } from '../src/ingestion/webhookAuth';

describe('NotificationService webhook delivery', () => {
  let dir: string;
  let dbPath: string;
  let store: LocalStore | undefined;
  let server: http.Server | undefined;
  let receivedPayload: unknown;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notif-webhook-'));
    dbPath = path.join(dir, 'test.sqlite');
    store = undefined;
    receivedPayload = null;
  });

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server!.close((err) => (err ? reject(err) : resolve()));
      });
      server = undefined;
    }
    if (store) {
      store.close();
      store = undefined;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('posts guest photo payload to the configured webhook', async () => {
    // D-14: a per-test temp-path store, constructed directly — not borrowed
    // from the process-wide store singleton. The two-argument
    // `new NotificationService(maxRetries, webhookUrl)` overload internally
    // falls back to that singleton, so the three-argument form below is
    // required, not merely the removal of an explicit lookup call.
    store = new LocalStore(dbPath);
    const jobId = `job-webhook-${Date.now()}`;
    store.upsertRegistration({
      id: jobId,
      name: 'Alice',
      email: 'alice@example.com',
      phone: '0900000000',
      mode: 'print',
      registered_at: new Date().toISOString(),
    });
    store.enqueueJob({ id: jobId, queued_at: Date.now() });

    // Resolution is gated on the client-side sweep() promise, not on the
    // server having merely received bytes — sweep()'s own saveNotification()
    // write happens after the client processes the response, and the test's
    // store must stay open until that write completes.
    await new Promise<void>((resolve, reject) => {
      server = http.createServer((req, res) => {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
        });
        req.on('end', () => {
          receivedPayload = JSON.parse(body);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        });
      });

      server.listen(0, '127.0.0.1', () => {
        const address = server!.address();
        if (!address || typeof address === 'string') throw new Error('Missing server address');
        const service = new NotificationService(1, store!, `http://127.0.0.1:${address.port}`);
        service
          .sendPhotoLink(jobId, 'https://example.com/photo.jpg')
          .then(() => service.sweep())
          .then(resolve, reject);
      });
    });

    const body = receivedPayload as Record<string, unknown>;
    // Exact-keys form, not toMatchObject: web-slide returns 200
    // unconditionally, so a status-only or toMatchObject assertion proves
    // nothing about payload shape (D-02, D-03).
    expect(Object.keys(body).sort()).toEqual(['guestName', 'jobId', 'mode', 'photoUrl', 'timestamp']);
    expect(body.jobId).toBe(jobId);
    expect(body.guestName).toBe('Alice');
    expect(body.photoUrl).toBe('https://example.com/photo.jpg');
    expect(body.mode).toBe('print');
    expect(typeof body.timestamp).toBe('string');
  });

  // K12: the photo webhook carries a guest's name and photo link; with a
  // secret set, the receiver can tell a real POST from a forged one using
  // the same header scheme /on-register verifies (src/ingestion/webhookAuth.ts).
  async function deliverOnce(opts: { webhookSecret?: string }): Promise<{ headers: http.IncomingHttpHeaders; raw: string }> {
    store = new LocalStore(dbPath);
    const jobId = `job-signed-${Date.now()}`;
    store.upsertRegistration({ id: jobId, name: 'Alice', email: '', phone: '', mode: 'print', registered_at: new Date().toISOString() });
    store.enqueueJob({ id: jobId, queued_at: Date.now() });
    let got: { headers: http.IncomingHttpHeaders; raw: string } | undefined;
    await new Promise<void>((resolve, reject) => {
      server = http.createServer((req, res) => {
        let raw = '';
        req.on('data', (c) => { raw += c; });
        req.on('end', () => {
          got = { headers: req.headers, raw };
          res.writeHead(200).end('{}');
        });
      });
      server.listen(0, '127.0.0.1', () => {
        const address = server!.address();
        if (!address || typeof address === 'string') throw new Error('Missing server address');
        const service = new NotificationService(1, store!, `http://127.0.0.1:${address.port}`, opts);
        service.sendPhotoLink(jobId, 'https://example.com/photo.jpg').then(() => service.sweep()).then(resolve, reject);
      });
    });
    return got!;
  }

  it('K12: with NOTIFY_WEBHOOK_SECRET set, the POST carries a signature the /on-register verifier accepts', async () => {
    const { headers, raw } = await deliverOnce({ webhookSecret: 'photo-secret' });
    const ts = String(headers['x-webhook-timestamp']);
    const id = String(headers['x-webhook-id']);
    expect(id).not.toBe('undefined');
    expect(verifySignature(Buffer.from(raw), ts, id, String(headers['x-webhook-signature']), 'photo-secret')).toBe(true);
    expect(verifySignature(Buffer.from(raw), ts, id, String(headers['x-webhook-signature']), 'other')).toBe(false);
  });

  it('K12: with no secret, no signature header is sent (unchanged behaviour)', async () => {
    const { headers } = await deliverOnce({ webhookSecret: '' });
    expect(headers['x-webhook-signature']).toBeUndefined();
  });
});
