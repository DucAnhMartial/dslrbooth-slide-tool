import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import request from 'supertest';

// ---------------------------------------------------------------------------
// PHO-03 (audit H7): `GET /photos/:filename` — the serving half.
//
// The bytes a guest's photo is made of now live on THIS machine's disk, and
// `event_photo.image_url` points at this route. Three properties are under
// test, and each one is a property of the shipped wiring in `createApp()`, not
// of a hand-assembled express app (the failure mode app.ts's own header
// describes: every suite assembling its own app in "the same order" and so
// being blind to a mistake made in the real one):
//
//   1. The route answers with the file's own bytes, and the Content-Type comes
//      from those bytes (a hard-coded four-entry map), never from the name.
//   2. Every refusal is the SAME 404 — a missing file, a path-traversal
//      attempt and a file that exists but is not an image cannot be told apart
//      by a scanner.
//   3. The IP gate (DISPLAY_IP_WHITELIST ∪ CMS_IP_WHITELIST) is the WHOLE of
//      the access control: a TV has no session (D-12), so a peer outside the
//      union gets a 403 and the file is never read.
//
// No network is touched. The directory is a throwaway under ./data/ that the
// suite removes itself.
// ---------------------------------------------------------------------------

const PATHS = vi.hoisted(() => {
  const stamp = `${process.pid}-${Date.now()}`;
  const storePath = `./data/test-photo-route-${stamp}.sqlite`;
  const photoDir = `./data/test-photo-route-photos-${stamp}`;
  process.env.LOCAL_STORE_PATH = storePath;
  process.env.PHOTO_STORE_DIR = photoDir;
  return { storePath, photoDir };
});

import { createApp } from '../src/app';
import { getConfig } from '../src/config';
import { getStore, type LocalStore } from '../src/state/localStore';
import { AgentServer } from '../src/agent/agentServer';
import { createQueueService, type QueueService } from '../src/queue/queueService';

// A JPEG signature plus filler. Only the first three bytes matter to the
// sniffer; the rest makes the body something worth comparing byte-for-byte.
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2048, 0x5a)]);

// Every spelling of the loopback peer supertest can present, so the positive
// case is not at the mercy of the host's IPv4/IPv6 preference.
const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];

let store: LocalStore;
let queue: QueueService;
let agentServer: AgentServer;
let admitted: ReturnType<typeof createApp>;
let blocked: ReturnType<typeof createApp>;
const photoDir = path.resolve(PATHS.photoDir);

beforeAll(() => {
  const base = getConfig();
  store = getStore();
  agentServer = new AgentServer();
  queue = createQueueService(agentServer, undefined, store);
  fs.mkdirSync(photoDir, { recursive: true });
  fs.writeFileSync(path.join(photoDir, 'JOB1234.jpg'), JPEG);
  fs.writeFileSync(path.join(photoDir, 'plain.txt'), 'this is not an image\n');

  // Same real createApp(), two configs: one whose DISPLAY allow-list names the
  // loopback peer and one that excludes it. `clientIp()` ignores
  // X-Forwarded-For (T-05-02), so a blocked peer cannot be faked with a
  // header; the only honest way to be blocked is a list that leaves it out.
  admitted = createApp({
    config: { ...base, PHOTO_STORE_DIR: PATHS.photoDir, DISPLAY_IP_WHITELIST: LOOPBACK, CMS_IP_WHITELIST: [] },
    store,
    queue,
    agentServer,
  });
  blocked = createApp({
    config: { ...base, PHOTO_STORE_DIR: PATHS.photoDir, DISPLAY_IP_WHITELIST: ['10.99.99.99'], CMS_IP_WHITELIST: ['10.99.99.98'] },
    store,
    queue,
    agentServer,
  });
});

afterAll(() => {
  agentServer?.stop();
  try {
    store?.close();
  } catch {
    /* already closed */
  }
  try {
    fs.rmSync(photoDir, { recursive: true, force: true });
  } catch {
    /* best effort */
  }
});

describe('Test 4: the route returns the file bytes with a Content-Type derived from them', () => {
  it('serves a stored JPEG to a whitelisted peer: 200, image/jpeg, nosniff, identical bytes', async () => {
    const res = await request(admitted).get('/photos/JOB1234.jpg').buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/jpeg');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(res.body as Buffer, JPEG)).toBe(0);
  });
});

describe('Test 5: every refusal is the same 404', () => {
  it('a missing file, a traversal attempt and a non-image file are indistinguishable', async () => {
    const missing = await request(admitted).get('/photos/khong-ton-tai.jpg');
    const traversal = await request(admitted).get('/photos/..%2f..%2fetc%2fpasswd');
    const notAnImage = await request(admitted).get('/photos/plain.txt');

    const shape = (r: request.Response) => ({
      status: r.status,
      type: r.headers['content-type'],
      body: r.body,
    });

    expect(missing.status).toBe(404);
    expect(shape(traversal)).toEqual(shape(missing));
    expect(shape(notAnImage)).toEqual(shape(missing));
  });
});

describe('Test 6: the IP gate is the whole of the access control', () => {
  it('refuses a peer outside DISPLAY ∪ CMS with 403 even for a file that exists', async () => {
    const res = await request(blocked).get('/photos/JOB1234.jpg');

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: 'Forbidden' });
    // The 403 is not the 404: a blocked peer learns nothing about whether the
    // name exists.
    const missing = await request(blocked).get('/photos/khong-ton-tai.jpg');
    expect(missing.status).toBe(403);
  });
});

describe('route edge cases: the serving half judges the BYTES, and odd names are refused cleanly', () => {
  it('(a) a file named .jpg whose content is an SVG is refused with the same 404', async () => {
    // A file that reached the directory by some route other than
    // photoAssetStore (a copy by hand, a restore from a backup) is still judged
    // by what it contains: the route re-sniffs, it does not trust the name.
    fs.writeFileSync(
      path.join(photoDir, 'imposter.jpg'),
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );

    const imposter = await request(admitted).get('/photos/imposter.jpg');
    const missing = await request(admitted).get('/photos/khong-ton-tai.jpg');

    expect(imposter.status).toBe(404);
    expect(imposter.headers['content-type']).not.toMatch(/svg/);
    expect({ status: imposter.status, type: imposter.headers['content-type'], body: imposter.body }).toEqual({
      status: missing.status,
      type: missing.headers['content-type'],
      body: missing.body,
    });
  });

  it('(b) dot-only names get the generic 404, and an empty name is a clean 404 without a stack trace', async () => {
    // supertest (like any WHATWG URL client) normalises `/photos/.` to
    // `/photos/` before sending, so the dot-only names have to go over a raw
    // socket to reach the handler at all.
    const server = admitted.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const port = (server.address() as AddressInfo).port;
    const raw = (rawPath: string) =>
      new Promise<{ status: number; type: string | undefined; text: string }>((resolve, reject) => {
        http
          .get({ host: '127.0.0.1', port, path: rawPath }, (res) => {
            let text = '';
            res.setEncoding('utf8');
            res.on('data', (c) => (text += c));
            res.on('end', () => resolve({ status: res.statusCode ?? 0, type: res.headers['content-type'], text }));
          })
          .on('error', reject);
      });

    try {
      const missing = await raw('/photos/khong-ton-tai.jpg');
      const dot = await raw('/photos/.');
      const dotdot = await raw('/photos/..');
      const empty = await raw('/photos/');

      expect(missing.status).toBe(404);
      for (const res of [dot, dotdot]) {
        expect(res).toEqual(missing);
      }
      // `/photos/` has no :filename, so it never reaches the handler; it is
      // Express's own 404, exactly as `/uploads/` is today. What matters is that
      // it is a 404 and carries no stack trace or file path.
      expect(empty.status).toBe(404);
      expect(empty.text).not.toMatch(/\bat .+\(.+:\d+:\d+\)/);
      expect(empty.text).not.toContain(photoDir);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
