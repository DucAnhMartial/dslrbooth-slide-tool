/**
 * The single shared source of "what counts as an allowed peer" for the two
 * display surfaces (`GET /display-screen` and `WS /display`, D-09). Reuses
 * the logic `/on-register` (`src/ingestion/mirrorReceiver.ts`) uses — that
 * router imports these functions too, so all allow-lists share one matcher.
 *
 * The parameter type of `clientIp` is a structural shape, not `Request`:
 * it must serve both an Express `Request` (which has `.ip`) and the raw
 * `http.IncomingMessage` delivered at the WebSocket `upgrade` event (which
 * has no Express `.ip` property at all) — that is precisely why the
 * fallback to `req.socket.remoteAddress` matters for the WS layer.
 *
 * No application-level proxy trust (`app.set('trust proxy', ...)`) is
 * enabled anywhere in this service (see `src/index.ts`). Without it,
 * `req.ip` resolves to the direct TCP peer, which is what
 * `DISPLAY_IP_WHITELIST` is meant to match. Enabling `trust proxy`
 * unscoped would let any client forge `X-Forwarded-For` and impersonate an
 * allow-listed address (T-05-02, T-01-10). Do not enable proxy trust to "fix" a deployment topology
 * change; scope it to the specific hop instead and re-verify this file's
 * reasoning first.
 */
export function clientIp(req: { ip?: string; socket: { remoteAddress?: string } }): string {
  return (req.ip || req.socket.remoteAddress || '').split(',')[0].trim();
}

export function isWhitelisted(ip: string, whitelist: string[]): boolean {
  // Development escape hatch only, same as Phase 1: an empty whitelist
  // allows every request. The production fail-fast checks on
  // DISPLAY_IP_WHITELIST / PROXY_IP_WHITELIST (src/config.ts) make this
  // branch unreachable in production.
  if (whitelist.length === 0) return true;
  return whitelist.some((allowed) => {
    if (allowed.endsWith('.*')) {
      // Keep the trailing dot so `192.168.1.*` cannot match `192.168.10.7`.
      const prefix = allowed.slice(0, -1);
      return ip.startsWith(prefix);
    }
    return ip === allowed;
  });
}
