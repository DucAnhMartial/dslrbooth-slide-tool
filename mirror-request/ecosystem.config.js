module.exports = {
  apps: [{
    name: 'mirror-service',
    script: './dist/index.js',
    // Default (`pm2 start ecosystem.config.js`). config.ts fail-fasts in
    // production unless WEBHOOK_HMAC_SECRET, PROXY_IP_WHITELIST and
    // DISPLAY_IP_WHITELIST are all set — see OPS-RUNBOOK §3. Starting here
    // without them crash-loops (with backoff, below) rather than serving.
    env: {
      NODE_ENV: 'production',
    },
    // `pm2 start ecosystem.config.js --env staging` — for a booth rehearsal on
    // a machine that does not yet hold the production secrets. Same code, same
    // process supervision; only the fail-fast gate differs. Never use this for
    // a real event: it leaves webhook signature verification and both IP
    // allow-lists disabled.
    env_staging: {
      NODE_ENV: 'staging',
    },
    error_file: './logs/pm2-error.log',
    out_file: './logs/pm2-out.log',
    time: true,
    autorestart: true,
    // K5/D5 (audit 2026-11-29): 10 restarts 2 s apart meant PM2 gave up for
    // good after ~20 s of a transient fault (disk full, MySQL restart). Keep
    // trying with exponential backoff (100 ms doubling, capped by PM2 at 15 s,
    // reset after 30 s of uptime) so the service comes back on its own.
    max_restarts: 100000,
    exp_backoff_restart_delay: 100,
  }],
};
