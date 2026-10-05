/**
 * The code-level egress gate for Phase 17's tests (D-01).
 *
 * WHY THIS EXISTS. `NotificationService.attemptDelivery()` has TWO ways onto
 * the network, not one:
 *
 *   1. `resolveDisplayableImageUrl(row.photoUrl, ...)` (notificationService.ts
 *      line 147), which — for any photoUrl whose path does not end in an image
 *      extension — runs `doFetch(url, { redirect: 'follow', ... })`
 *      (resolveImageUrl.ts line 76). That is a real request to the guest's OWN
 *      photo URL. The six rows that failed in production in August were all
 *      `fotoshare.co/i/<7 characters>`, and that path IS a bearer credential
 *      for one person's photo: once it appears in a third party's access log
 *      it cannot be taken back.
 *   2. The webhook POST itself (line 165).
 *
 * Pointing the webhook at a dead port closes path 2 and does nothing at all
 * about path 1. Hence this wrapper.
 *
 * WHY `globalThis.fetch` AND NOT `opts.fetchImpl`. `resolveDisplayableImageUrl`
 * does accept `opts.fetchImpl` (resolveImageUrl.ts line 74: `opts.fetchImpl ??
 * fetch`), but `attemptDelivery()` passes it only `{ timeoutMs }`, so a test
 * outside NotificationService has no way to inject one without changing
 * production code for a test's sake. Replacing `globalThis.fetch` is the one
 * seam that sees both paths.
 *
 * WHAT IT DOES. `installLoopbackOnlyFetch()` swaps `globalThis.fetch` for a
 * wrapper that THROWS (rejects) for any target whose hostname is not in a
 * closed set, and counts what it let through and what it refused. A target it
 * cannot parse as a URL is refused too: a destination that cannot be observed
 * is a failure, not a pass.
 *
 * THE MATCH IS SET MEMBERSHIP BY STRING EQUALITY, deliberately. Prefix and
 * substring tests are wrong here, and measured to be: the hostname of
 * `http://127.0.0.1.evil.com/x` is `127.0.0.1.evil.com`, which satisfies BOTH
 * "starts with 127." AND "contains 127.0.0.1". A loose match would open
 * exactly the door this file exists to shut. Two further measured details:
 * `new URL('http://[::1]:1/x').hostname` is `[::1]` WITH the square brackets,
 * so that is the form in the set; and `127.0.0.2` is absent on purpose, since
 * every receiver in this phase binds exactly 127.0.0.1.
 *
 * WHAT IT CANNOT SEE — read this before treating `blockedCount === 0` as proof
 * of anything stronger than it is:
 *
 *   (a) Redirect hops. A `globalThis.fetch` wrapper sees only the call that
 *       went through it. When a request is made with `redirect: 'follow'`
 *       (and resolveImageUrl.ts line 76 does exactly that), undici follows the
 *       Location chain INSIDE itself, so only the FIRST URL is ever checked.
 *       An allowed loopback URL that redirected to a public host would not be
 *       counted. This is why the second layer is not redundant: every photoUrl
 *       used in this phase ends in `.jpg`, which makes resolveImageUrl return
 *       at line 70 before any request is formed, so there is no redirect chain
 *       to miss.
 *   (b) A module that calls Node's `http` / `https` directly. Those never touch
 *       `globalThis.fetch`. There is no such module in `src/` today (checked),
 *       but a new one would bypass this gate without turning any test red.
 *
 * Shape follows the other helpers in this directory: pure exports, no
 * import-time side effects. Nothing happens until `installLoopbackOnlyFetch()`
 * is called, and `restore()` puts back what it replaced.
 */

/** Hostnames as `new URL(...).hostname` reports them — note the brackets on IPv6. */
const ALLOWED = new Set(['127.0.0.1', 'localhost', '[::1]']);

export interface LoopbackOnlyFetch {
  /** Calls that reached the real fetch (loopback targets). Live, not a snapshot. */
  allowedCount: number;
  /** Calls refused. Live, not a snapshot. */
  blockedCount: number;
  /**
   * What was refused: the HOSTNAME only, never the path or query, because the
   * path of a share URL is the credential this gate exists to protect. An
   * unparseable target is recorded as `<unparseable>`.
   */
  blockedHosts: string[];
  /** Puts back the fetch that was installed before this one. Idempotent. */
  restore(): void;
}

/** Returns the hostname of a fetch target, or undefined when it is not a URL. */
function hostnameOf(input: unknown): string | undefined {
  try {
    if (typeof input === 'string') return new URL(input).hostname;
    if (input instanceof URL) return input.hostname;
    if (typeof Request !== 'undefined' && input instanceof Request) return new URL(input.url).hostname;
  } catch {
    return undefined;
  }
  return undefined;
}

export function installLoopbackOnlyFetch(): LoopbackOnlyFetch {
  const original = globalThis.fetch;

  const handle: LoopbackOnlyFetch = {
    allowedCount: 0,
    blockedCount: 0,
    blockedHosts: [],
    restore() {
      if (globalThis.fetch === wrapper) globalThis.fetch = original;
    },
  };

  const wrapper = async function loopbackOnlyFetch(
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1],
  ): Promise<Response> {
    const host = hostnameOf(input);
    if (host === undefined || !ALLOWED.has(host)) {
      handle.blockedCount += 1;
      handle.blockedHosts.push(host ?? '<unparseable>');
      // The message names the host and nothing else: no path, no query.
      throw new Error(
        `loopbackOnlyFetch: refused a request to ${host === undefined ? 'an unparseable target' : `non-loopback host "${host}"`}`,
      );
    }
    handle.allowedCount += 1;
    return original.call(globalThis, input, init);
  } as typeof fetch;

  globalThis.fetch = wrapper;
  return handle;
}
