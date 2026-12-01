import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { LocalStore } from '../src/state/localStore';
import { SAFE_AGENT_CONFIG_FIELDS, pickSafeAgentConfig } from '../src/agent/agentConfigContract';
import { validateAgentConfigSubmission } from '../src/cms/cmsAgentRoutes';

// The dslrBooth Local API password is the booth PC's own setting, typed in the
// Agent. The CMS no longer stores or pushes it: a stale CMS copy used to
// overwrite the booth's correct password on every connect (UAT 2026-12-01).

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('dslrBooth password is not CMS-managed', () => {
  it('is not a safe field, so it is never sent to the Agent', () => {
    expect(SAFE_AGENT_CONFIG_FIELDS).not.toContain('dslrBoothPassword');
    expect(pickSafeAgentConfig({ logLevel: 'info', dslrBoothApiPort: 1500, dslrBoothPassword: 'old' }))
      .toEqual({ logLevel: 'info', dslrBoothApiPort: 1500 });
  });

  it('a CMS save carrying it is refused, not silently stored', () => {
    expect(validateAgentConfigSubmission({ dslrBoothPassword: 'x' }).ok).toBe(false);
  });

  it('the upgrade removes a stored password from current and previous config', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-agent-nopw-'));
    dirs.push(dir);
    const file = path.join(dir, 'store.sqlite');
    new LocalStore(file).close();

    const raw = new Database(file);
    const max = (raw.prepare('SELECT MAX(version) AS v FROM schema_version').get() as { v: number }).v;
    raw.prepare('DELETE FROM schema_version WHERE version = ?').run(max);
    raw.prepare(
      `INSERT INTO agent_config (booth_id, current_json, previous_json, updated_at) VALUES ('default', ?, ?, 'now')`,
    ).run(
      JSON.stringify({ logLevel: 'info', dslrBoothApiPort: 1500, dslrBoothPassword: 'old' }),
      JSON.stringify({ dslrBoothApiPort: 5000, dslrBoothPassword: 'older' }),
    );
    raw.close();

    new LocalStore(file).close();
    const after = new Database(file, { readonly: true });
    const row = after.prepare(`SELECT current_json, previous_json FROM agent_config WHERE booth_id = 'default'`).get() as
      { current_json: string; previous_json: string };
    after.close();
    expect(JSON.parse(row.current_json)).toEqual({ logLevel: 'info', dslrBoothApiPort: 1500 });
    expect(JSON.parse(row.previous_json)).toEqual({ dslrBoothApiPort: 5000 });
  });
});
