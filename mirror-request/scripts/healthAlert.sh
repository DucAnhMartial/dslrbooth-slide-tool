#!/usr/bin/env bash
# K3 (audit 2026-11-29): /health is pull-only and nobody pulled it. Run this
# from cron every 5 minutes (DEPLOYMENT.md §5): it POSTs to ALERT_WEBHOOK_URL
# when the service turns degraded, stops answering, or recovers - only when
# that state CHANGES, so a standing warning does not page every 5 minutes
# (it is re-sent once a day while it stands).
# If HEALTHCHECK_PING_URL is set it is pinged on every run where /health
# answered with a real report: an external dead-man's switch (e.g.
# healthchecks.io) then alerts when the pings stop (host down, cron broken,
# this script broken).
# Needs curl and node. Keys come from the environment, else from ../.env.
set -u
# cron runs with PATH=/usr/bin:/bin; node is installed in /usr/local/bin.
export PATH="/usr/local/bin:$PATH"
command -v node >/dev/null || { echo "health-alert: node not found in PATH=$PATH" >&2; exit 2; }

dir="$(cd "$(dirname "$0")/.." && pwd)"
envval() {
  local v="${!1:-}"
  if [ -z "$v" ] && [ -f "$dir/.env" ]; then
    v="$(grep -E "^$1=" "$dir/.env" | tail -n 1 | cut -d= -f2- | sed -e "s/^[\"']//" -e "s/[\"']$//")"
  fi
  printf '%s' "$v"
}

port="$(envval PORT)"
health_url="${HEALTH_URL:-http://127.0.0.1:${port:-3002}/health}"
alert_url="$(envval ALERT_WEBHOOK_URL)"
ping_url="$(envval HEALTHCHECK_PING_URL)"
state_file="${HEALTH_ALERT_STATE_FILE:-$dir/logs/health-alert.state}"
mkdir -p "$(dirname "$state_file")"

# Line 1: the state key (numbers masked, so "held for 183s" vs "188s" is the
# same state; a degraded key carries today's date, so it repeats daily).
# Lines 2+: the human message.
if body="$(curl -fsS --max-time 10 "$health_url" 2>&1)"; then
  report="$(printf '%s' "$body" | node -e '
    let s = "";
    process.stdin.on("data", (d) => (s += d)).on("end", () => {
      let r;
      try { r = JSON.parse(s); } catch { r = null; }
      if (!r || typeof r.status !== "string") {
        console.log("down\nExtension Service /health answered with something that is not a health report.");
      } else if (r.status === "ok") {
        console.log("ok\nExtension Service /health is ok again.");
      } else {
        const w = (Array.isArray(r.warnings) ? r.warnings : []).map(String).sort();
        // The local date (added after masking) re-sends a standing state once a day (audit N4).
        const key = w.join(" | ").replace(/\d+/g, "#").replace(/\n/g, " ");
        console.log(`degraded | ${new Date().toLocaleDateString("sv")} | ${key}`);
        console.log(`Extension Service /health is ${r.status}:\n` + w.map((x) => `- ${x}`).join("\n"));
      }
    });')"
  # Ping only on a parsed report, so a broken script/host stops the pings.
  case "$report" in ok*|degraded*) parsed=1 ;; *) parsed= ;; esac
  if [ -n "$parsed" ] && [ -n "$ping_url" ]; then curl -fsS --max-time 10 -o /dev/null "$ping_url" || true; fi
else
  report="$(printf 'down\nExtension Service /health did not answer: %s' "$body")"
fi

key="$(printf '%s\n' "$report" | head -n 1)"
message="$(printf '%s\n' "$report" | tail -n +2)"
[ -n "$key" ] || { echo "health-alert: could not build a health report" >&2; exit 2; }
last="$(cat "$state_file" 2>/dev/null || true)"

[ "$key" = "$last" ] && exit 0
# First run on a healthy service: remember it, say nothing.
if [ -z "$last" ] && [ "$key" = "ok" ]; then printf '%s' "$key" > "$state_file"; exit 0; fi

if [ -z "$alert_url" ]; then
  echo "health-alert: ALERT_WEBHOOK_URL is not set; state is now: $message" >&2
  printf '%s' "$key" > "$state_file"
  exit 0
fi

severity=error
[ "$key" = "ok" ] && severity=info
payload="$(MSG="$message" SEV="$severity" node -e '
  console.log(JSON.stringify({ source: "extension-service-healthcheck", severity: process.env.SEV,
    message: process.env.MSG, timestamp: new Date().toISOString() }));')"

if curl -fsS --max-time 10 -o /dev/null -H 'content-type: application/json' --data-binary "$payload" "$alert_url"; then
  printf '%s' "$key" > "$state_file"
else
  # State not saved: the next run retries the alert.
  echo "health-alert: POST to ALERT_WEBHOOK_URL failed" >&2
  exit 1
fi
