/**
 * PHO-05 (audit M9): the single entrance gate for a guest-photo URL.
 *
 * `photoUrl` arrives as a query-string value on a local HTTP trigger that
 * nothing authenticates, and it ends up persisted, pushed to the room screen
 * and emailed to a guest. Before this gate the only check was "not empty".
 *
 * The allow-list is an ADDITIONAL gate in front of the existing URL helpers
 * in display/imageUrlResolver.ts; it does not modify them (ROADMAP protects
 * them as the vendor-migration path).
 *
 * Two design constraints are load-bearing:
 *
 *  - The module takes the allow-list as a PARAMETER and never reads the
 *    configuration itself. Every value that reaches the queue service is
 *    injected through its constructor (the Phase 2 test seam), and a direct
 *    read here would make every test depend on the machine's `.env`.
 *
 *  - No provider domain is hardcoded here. The real value lives only in
 *    `.env` (and its documented example). ROADMAP note 2: the day the booth
 *    vendor changes its domain, a literal in the code would make EVERY photo
 *    fail at the entrance; with the value in `.env` it is a one-line config
 *    change instead of a release.
 *
 * The module neither logs nor throws: it returns the reason, and the call
 * site decides what to write. That keeps the log line (reason + hostname,
 * never the URL) a decision made in one place.
 */

export type PhotoUrlRejection = 'empty' | 'unparseable' | 'scheme' | 'credentials' | 'host_not_allowed';

export type PhotoUrlVerdict =
  | { ok: true; url: URL }
  | { ok: false; reason: PhotoUrlRejection; hostname?: string };

/**
 * One normalisation for BOTH sides of the comparison (the URL's hostname and
 * every allow-list entry): trim, lower-case, drop exactly one trailing dot
 * (the FQDN form `example.com.`). Normalising only one side is the source of
 * a silent edge case: an entry written as `.Example.COM` in `.env` would then
 * never match anything.
 */
function normalizeHost(value: string): string {
  const lower = value.trim().toLowerCase();
  return lower.endsWith('.') ? lower.slice(0, -1) : lower;
}

/**
 * True when `hostname` equals an allow-list entry or is a subdomain of one.
 *
 * "Equal OR subdomain" is what lets a single entry cover both the share page
 * host and the CDN host serving the image (the CDN host is a subdomain of the
 * page host). It is NOT `hostname.endsWith(entry)`: a bare `endsWith` accepts
 * `evilexample.com` for the entry `example.com`, a domain anyone can register.
 * The dot in `'.' + entry` is what pins the match to a label boundary.
 *
 * The verdict does not depend on the order of the entries.
 *
 * An EMPTY list allows every host. That is a development escape hatch only,
 * copied verbatim from the precedent in security/ipAllowlist.ts:31-35
 * (`if (whitelist.length === 0) return true`). It is safe only because the
 * production fail-fast check in config.ts makes the empty-list branch
 * unreachable in production; the test suite pins that coupling.
 */
export function isPhotoHostAllowed(hostname: string, allowedHosts: readonly string[]): boolean {
  const entries = allowedHosts.map(normalizeHost).filter((entry) => entry !== '');
  if (entries.length === 0) return true;
  const h = normalizeHost(hostname);
  if (h === '') return false;
  return entries.some((entry) => h === entry || h.endsWith('.' + entry));
}

/**
 * Parse `raw` and decide whether it may be persisted and sent.
 *
 * Rules, in this order: empty -> `empty`; does not parse -> `unparseable`;
 * not `https:` -> `scheme`; carries userinfo -> `credentials` (so a URL like
 * `https://trusted@elsewhere/` cannot fool a human reader); host outside the
 * allow-list -> `host_not_allowed`.
 *
 * Only `https:` is accepted. That is this plan's decision, not ROADMAP's, and
 * `scheme` is a reason of its own in the log so a vendor that someday only
 * serves plain `http` is distinguishable from an empty allow-list.
 *
 * `hostname`, when present on a rejection, is the normalised host and is the
 * only part of the URL that is safe to log.
 */
export function parseAllowedPhotoUrl(raw: string, allowedHosts: readonly string[]): PhotoUrlVerdict {
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: false, reason: 'empty' };

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'unparseable' };
  }

  const hostname = normalizeHost(url.hostname);
  const rejection = (reason: PhotoUrlRejection): PhotoUrlVerdict =>
    hostname === '' ? { ok: false, reason } : { ok: false, reason, hostname };

  if (url.protocol !== 'https:') return rejection('scheme');
  if (url.username !== '' || url.password !== '') return rejection('credentials');
  if (!isPhotoHostAllowed(hostname, allowedHosts)) return rejection('host_not_allowed');
  return { ok: true, url };
}
