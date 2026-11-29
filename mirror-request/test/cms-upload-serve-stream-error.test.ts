import { describe, it, expect, vi, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import { serveUploadedAsset } from '../src/cms/uploadHandler';

// PNG signature + padding: enough for sniffImageKind to say "png".
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);

describe('serveUploadedAsset — read stream error after stat', () => {
  afterEach(() => vi.restoreAllMocks());

  it('ends the response instead of crashing when the file vanishes before the stream opens', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upload-serve-'));
    fs.writeFileSync(path.join(dir, 'a.png'), PNG);

    const uncaught = vi.fn();
    process.on('uncaughtException', uncaught);
    vi.spyOn(fs, 'createReadStream').mockImplementation(() => {
      const r = new Readable({ read() {} });
      setImmediate(() => r.emit('error', Object.assign(new Error('ENOENT'), { code: 'ENOENT' })));
      return r as unknown as fs.ReadStream;
    });

    const app = express();
    app.get('/uploads/:filename', serveUploadedAsset(dir));
    try {
      const err = await request(app)
        .get('/uploads/a.png')
        .timeout(2000)
        .then(
          () => undefined,
          (e: { timeout?: number }) => e,
        );
      // The connection is torn down promptly (headers already promised a body),
      // not left hanging until the client times out.
      expect(err).toBeDefined();
      expect(err?.timeout).toBeUndefined();
      expect(uncaught).not.toHaveBeenCalled();
    } finally {
      process.off('uncaughtException', uncaught);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
