import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

// K14/D5 (audit 2026-11-29): a throw inside a timer (tick() on SQLITE_FULL,
// for example) used to kill the process mid-write, and PM2 gave up after 10
// restarts 2 s apart. src/index.ts cannot be imported here (it opens a real
// listener), so the wiring is pinned on its source text.
const indexSrc = fs.readFileSync(path.join(__dirname, '../src/index.ts'), 'utf8');
const ecosystem = createRequire(__filename)('../ecosystem.config.js') as {
  apps: Array<Record<string, unknown>>;
};

describe('crash restart', () => {
  it('index.ts logs and shuts down with code 1 on uncaughtException and unhandledRejection', () => {
    expect(indexSrc).toMatch(/process\.on\('uncaughtException',\s*\(err\)\s*=>\s*crash\(/);
    expect(indexSrc).toMatch(/process\.on\('unhandledRejection',\s*\(reason\)\s*=>\s*crash\(/);
    expect(indexSrc).toMatch(/function crash\([\s\S]*?log\.error\([\s\S]*?shutdown\(1\)/);
    // A hung server.close() must not keep a crashed process alive.
    expect(indexSrc).toMatch(/setTimeout\(\(\) => process\.exit\(1\), \d+\)\.unref\(\)/);
  });

  it('PM2 keeps restarting with exponential backoff instead of giving up after 10', () => {
    const app = ecosystem.apps[0];
    expect(app.max_restarts as number).toBeGreaterThanOrEqual(1000);
    expect(app.exp_backoff_restart_delay).toBeGreaterThan(0);
    expect(app.restart_delay).toBeUndefined();
  });
});
