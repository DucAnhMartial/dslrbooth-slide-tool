import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.{test,spec}.?(c|m)[jt]s?(x)', 'test/**/*.{test,spec}.?(c|m)[jt]s?(x)'],
    // Removes the per-test SQLite files the constructor-seam pattern creates.
    // See test/global-teardown.ts for why, and for the scoping guarantee that
    // keeps it away from the real store and the backups.
    globalSetup: ['./test/global-teardown.ts'],
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'error',
      AGENT_WS_TOKEN: 'test-agent-token',
      DB_PASSWORD: 'test-db-password',
      WEBHOOK_HMAC_SECRET: 'test-webhook-secret',
      // K12: unset, so photo webhooks stay unsigned unless a test injects a secret.
      NOTIFY_WEBHOOK_SECRET: '',
      // Pinned so /health's disk check never depends on a developer's .env.
      HEALTH_DISK_MIN_FREE_PCT: '10',
      LOCAL_STORE_PATH: './data/test-extension-service.sqlite',
      // Phase 8 (D-13/D-14). CMS_USERNAME and CMS_PASSWORD_HASH go through
      // config.ts's required() check, so they MUST be supplied here in the
      // same commit that adds them to config.ts — otherwise every existing
      // test fails at loadConfig(), for want of a value rather than for any
      // real defect. CMS_IP_WHITELIST and CMS_SESSION_COOKIE_NAME are not
      // required() keys but are pinned here so a test never depends on a
      // developer's own .env.
      //
      // The hash below is a real scrypt digest (N=2^14, r=8, p=1) of the
      // string 'test-cms-password', minted by scripts/hashCmsPassword.ts. It
      // is a test fixture, not a credential: nothing in production reads it,
      // and the plaintext it covers is published in this comment on purpose
      // so no future reader mistakes it for a leaked secret.
      CMS_USERNAME: 'test-operator',
      CMS_PASSWORD_HASH:
        '787573058ca13b1fccd1066f920d3277:9f4c0257894e8a206c18c88bd9dfa13179f31ff28797230aa8b66acca9a5efec3e95bf87ae1b8876b014d43cb8d2457d7f9c85f0b2448fa25126d8e4af43e5ac',
      CMS_IP_WHITELIST: '',
      CMS_SESSION_COOKIE_NAME: 'cms_session',
      // Pinned for the reason the comment above already gives, and it was the
      // one allow-list left out. A real deployment configuring
      // DISPLAY_IP_WHITELIST in `.env` turned config-validation.test.ts red
      // on that machine alone — the suite must not depend on a developer's
      // own .env. Suites that need a non-empty list still set it themselves
      // in `vi.hoisted`, which runs after this block is applied.
      DISPLAY_IP_WHITELIST: '',
      // PHO-05: pinned empty in the same commit that adds the key, for the
      // same reason as the allow-lists above — the suite must not depend on a
      // developer's own .env. Empty means "any https host" outside
      // production; suites that need a real list inject it through the
      // QueueService constructor.
      PHOTO_URL_ALLOWED_HOSTS: '',
      // PHO-03: pinned for the same reason, in the commit that adds the keys.
      // The directory is under ./data/ with a `test-` prefix so that
      // test/global-teardown.ts removes it, and so that a run can never write
      // guest-photo bytes into the real ./data/photos of the machine it ran on.
      // The numeric keys are pinned to their defaults; a case that needs another
      // value injects it through createPhotoAssetStore(...).
      PHOTO_STORE_DIR: './data/test-photos',
      PHOTO_FETCH_MAX_BYTES: '5242880',
      PHOTO_FETCH_TIMEOUT_MS: '15000',
      PHOTO_FETCH_MAX_REDIRECTS: '3',
      // PHO-04: the four sweep keys pinned to their defaults, in the commit that
      // adds them to .env.example, so a developer's own .env (an inverted window
      // turns the sweep off) cannot change what the suite measures. A case that
      // needs another value injects it through createPhotoImageSweeper({...}).
      PHOTO_SWEEP_INTERVAL_MS: '30000',
      PHOTO_SWEEP_LIMIT: '5',
      PHOTO_SWEEP_MIN_AGE_MS: '10000',
      PHOTO_SWEEP_LOOKBACK_MS: '7200000',
      // PHO-06: the streak threshold pinned to its default, in the commit that
      // adds it to .env.example, so a developer's own .env cannot make the suite
      // measure a different N. A case that needs another value injects it
      // through deps.config.
      PHOTO_STREAK_THRESHOLD: '3',
    },
  },
});
