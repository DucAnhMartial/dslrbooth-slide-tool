import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

// K3 (audit 2026-11-29): scripts/healthAlert.sh turns the pull-only /health
// into a push. Driven against loopback servers only.
const run = promisify(execFile);
const SCRIPT = path.join(__dirname, '../scripts/healthAlert.sh');

let health: { status: string; warnings: string[] } | 'garbage';
let alerts: Array<{ severity: string; message: string }>;
let pings: number;
let servers: http.Server[];
let dir: string;

function listen(handler: http.RequestListener): Promise<string> {
  const server = http.createServer(handler);
  servers.push(server);
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    resolve(`http://127.0.0.1:${(server.address() as { port: number }).port}`);
  }));
}

let env: Record<string, string>;

beforeEach(async () => {
  servers = [];
  alerts = [];
  pings = 0;
  health = { status: 'ok', warnings: [] };
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-health-alert-'));
  const h = await listen((_req, res) => res.end(health === 'garbage' ? '<html>' : JSON.stringify(health)));
  const a = await listen((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c)).on('end', () => { alerts.push(JSON.parse(b)); res.end('{}'); });
  });
  const p = await listen((_req, res) => { pings += 1; res.end('ok'); });
  env = {
    PATH: process.env.PATH ?? '',
    HEALTH_URL: `${h}/health`,
    ALERT_WEBHOOK_URL: a,
    HEALTHCHECK_PING_URL: p,
    HEALTH_ALERT_STATE_FILE: path.join(dir, 'state'),
  };
});

afterEach(async () => {
  await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
  fs.rmSync(dir, { recursive: true, force: true });
});

const once = (over: Record<string, string> = {}) => run('bash', [SCRIPT], { env: { ...env, ...over } });

describe('scripts/healthAlert.sh', () => {
  it('a first healthy run says nothing but pings the dead-man switch', async () => {
    await once();
    expect(alerts).toEqual([]);
    expect(pings).toBe(1);
  });

  it('alerts once when degraded, not again while the same warnings stand (numbers may tick), then on recovery', async () => {
    await once();
    health = { status: 'degraded', warnings: ['The booth has held job j1 for 183s'] };
    await once();
    health = { status: 'degraded', warnings: ['The booth has held job j1 for 488s'] };
    await once();
    expect(alerts).toHaveLength(1);
    expect(alerts[0].severity).toBe('error');
    expect(alerts[0].message).toContain('held job j1 for 183s');

    health = { status: 'degraded', warnings: ['The booth has held job j1 for 500s', 'ALERT_WEBHOOK_URL is not configured'] };
    await once();
    expect(alerts).toHaveLength(2);

    health = { status: 'ok', warnings: [] };
    await once();
    expect(alerts).toHaveLength(3);
    expect(alerts[2].severity).toBe('info');
    expect(pings).toBe(5);
  });

  it('alerts when /health does not answer or answers garbage, and does not ping', async () => {
    await once({ HEALTH_URL: 'http://127.0.0.1:1/health' });
    expect(alerts).toHaveLength(1);
    expect(alerts[0].message).toContain('did not answer');
    expect(pings).toBe(0);

    health = 'garbage';
    await once();
    // Still "down", same state: no second alert.
    expect(alerts).toHaveLength(1);
  });

  it('runs under the bare cron PATH (node lives in /usr/local/bin)', async () => {
    await once({ PATH: '/usr/bin:/bin' });
    health = { status: 'degraded', warnings: ['x'] };
    await once({ PATH: '/usr/bin:/bin' });
    expect(alerts).toHaveLength(1);
    expect(pings).toBe(2);
  });

  it('without node it fails loudly and does not ping the dead-man switch', async () => {
    // A copy whose PATH prepend points nowhere, so node is not found.
    fs.mkdirSync(path.join(dir, 'scripts'));
    const copy = path.join(dir, 'scripts/healthAlert.sh');
    fs.writeFileSync(copy, fs.readFileSync(SCRIPT, 'utf8').split('/usr/local/bin').join('/nonexistent'));
    const r = run('bash', [copy], { env: { ...env, PATH: '/usr/bin:/bin' } });
    await expect(r).rejects.toMatchObject({ code: 2 });
    expect(pings).toBe(0);
    expect(alerts).toEqual([]);
  });

  it('answering garbage is not a parsed report: no ping', async () => {
    health = 'garbage';
    await once();
    expect(alerts).toHaveLength(1);
    expect(pings).toBe(0);
  });

  it('a failed alert POST keeps the old state, so the next run retries', async () => {
    health = { status: 'degraded', warnings: ['x'] };
    await expect(once({ ALERT_WEBHOOK_URL: 'http://127.0.0.1:1/' })).rejects.toThrow();
    await once();
    expect(alerts).toHaveLength(1);
  });

  it('a standing degraded state is re-sent once a day, so a count that grows is not silent forever (audit N4)', async () => {
    health = { status: 'degraded', warnings: ['1 job(s) failed'] };
    await once();
    health = { status: 'degraded', warnings: ['12 job(s) failed'] };
    await once();
    expect(alerts).toHaveLength(1);

    // The next day: the stored key carries yesterday's date.
    const state = path.join(dir, 'state');
    fs.writeFileSync(state, fs.readFileSync(state, 'utf8').replace(/\d{4}-\d{2}-\d{2}/, '2000-01-01'));
    await once();
    expect(alerts).toHaveLength(2);
    expect(alerts[1].message).toContain('12 job(s) failed');
  });
});
