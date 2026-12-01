import { describe, it, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';
import { createCmsRouter } from '../src/cms/cmsRouter';
import { hashPassword } from '../src/cms/cmsAuth';
import { BOOTH_LINK } from './helpers/cmsBoothLink';

// UAT 2026-12-01: behind the nginx proxy every login came from 192.168.12.3,
// so one operator's typos locked everyone out for the window. Behind a proxy
// listed in PROXY_IP_WHITELIST the throttle keys on the X-Real-IP it sets;
// from any other peer that header is ignored, so it cannot be spoofed.

const PROXY = '192.168.12.3';
const CFG = {
  CMS_USERNAME: 'operator',
  CMS_PASSWORD_HASH: hashPassword('right-pass-01'),
  CMS_SESSION_COOKIE_NAME: 'cms_session',
  CMS_LOGIN_RATE_LIMIT_WINDOW_MS: 900_000,
  CMS_LOGIN_RATE_LIMIT_MAX: 3,
  CMS_LOGIN_RATE_LIMIT_MAX_KEYS: 100,
  PROXY_IP_WHITELIST: [PROXY],
};
const OFFLINE_AGENT = { channel: () => ({ isAgentOnline: () => false, sendEvent: () => false }) };

const dirs: string[] = [];
const stores: LocalStore[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function app(peer: string): express.Express {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-cms-proxy-login-'));
  dirs.push(dir);
  const store = new LocalStore(path.join(dir, 'test.sqlite'));
  stores.push(store);
  const a = express();
  a.use((req, _res, next) => {
    Object.defineProperty(req, 'ip', { value: peer, configurable: true });
    next();
  });
  a.use('/cms', createCmsRouter(store, CFG, OFFLINE_AGENT, BOOTH_LINK, { now: () => 1_000 }));
  return a;
}

const wrong = (a: express.Express, realIp: string) =>
  request(a).post('/cms/login').set('X-Real-IP', realIp).type('form').send({ username: 'operator', password: 'nope' });

describe('CMS login throttle behind the reverse proxy', () => {
  it('locks out only the client that kept failing, not everyone behind the proxy', async () => {
    const a = app(PROXY);
    for (let i = 0; i < 3; i++) await wrong(a, '100.64.0.7').expect(401);
    await wrong(a, '100.64.0.7').expect(429);
    await wrong(a, '192.168.12.50').expect(401);
  });

  it('ignores X-Real-IP from a peer that is not the trusted proxy', async () => {
    const a = app('10.9.9.9');
    for (let i = 0; i < 3; i++) await wrong(a, `1.1.1.${i}`).expect(401);
    await wrong(a, '1.1.1.99').expect(429);
  });
});
