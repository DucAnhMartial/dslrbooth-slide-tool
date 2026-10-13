import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { EXTENSION_FOR_KIND, sniffImageKind } from '../cms/uploadHandler';
import { isFetchableShareUrl } from '../display/imageUrlResolver';
import { parseAllowedPhotoUrl } from './photoUrlPolicy';

/**
 * PHO-03 (audit H7): fetch a guest photo's bytes onto THIS machine's disk.
 *
 * Until this module existed the bytes of every guest's photograph lived only on
 * the booth vendor's servers: every `event_photo` row pointed at a CDN host the
 * vendor itself calls "legacy". The day that host goes away, the whole history
 * of every event goes with it. This is the other half of the fix — the route
 * that serves the files is `GET /photos/:filename` in app.ts, which reuses
 * `serveUploadedAsset()` unchanged.
 *
 * THIS REVERSES A DECISION. Phase 8 D-10 said "no second copy of real guests'
 * photographs to secure". PHO-03 negates exactly that clause (approved at
 * milestone level: audit H7 -> PROJECT.md target feature -> ROADMAP SC2). From
 * here on there IS a second copy, and `.gitignore`, the file mode below and the
 * delete lifecycle (15-03) are the three halves of securing it.
 *
 * THIS IS A NEW ATTACK SURFACE, not a copy of an existing one. Before, the
 * server fetched only the share PAGE, capped at 256 KB. The image address is
 * the `og:image` of that page, i.e. chosen by a third party, and the server now
 * fetches it and writes what comes back to disk. Six controls close it, and the
 * ORDER below is part of the contract (each has a test that goes red when the
 * control is removed):
 *
 *   1. the job id is checked before it becomes part of a file name;
 *   2. the allow-list (and the literal-address SSRF guard) runs BEFORE the
 *      first request is sent, so a refused host is never contacted;
 *   3. `redirect: 'manual'`, with the same check re-run on EVERY hop. A
 *      `redirect: 'follow'` fetch has already sent the request to the next host
 *      by the time its address could be inspected;
 *   4. the size ceiling is measured on the STREAM and the stream is cancelled
 *      the moment it is exceeded. Buffering the whole body first and truncating
 *      afterwards (what the share-page code does, harmlessly at 256 KB) would
 *      let a hostile 2 GB response into memory before the ceiling bit;
 *   5. the first bytes must sniff as one of the four allowed image types BEFORE
 *      anything is written. The route serves by file NAME, not by database row,
 *      so a stray file on disk is reachable even if nothing points at it;
 *   6. one deadline for the whole operation, written to a temp name and renamed
 *      into place so a download that dies half way never leaves a partial file
 *      under the real name.
 *
 * What this does NOT close: DNS-level SSRF (an allow-listed host that resolves
 * to a private address). `isFetchableShareUrl` is a literal-address check and
 * says so itself; 15-RESEARCH lists the resolution-time fix as out of scope.
 *
 * The module holds no SQL and does not read `config.ts` (every value is
 * injected, the Phase 2 test seam) and does not log: it throws an error whose
 * `reason` is a code, and the caller decides what to write. A URL is never part
 * of any message here — a share path is a bearer credential for one person's
 * photo.
 */

/** URL prefix the stored files are served under. The ONE place it is spelled. */
export const PHOTO_ROUTE_PREFIX = '/photos/';

export type PhotoAssetRejection =
  | 'bad_job_id'
  | 'url_rejected'
  | 'too_many_redirects'
  | 'http_status'
  | 'too_large'
  | 'not_an_image'
  | 'write_failed'
  // The network itself failed or the deadline passed. A reason of its own so
  // it is not read as a verdict on the content (`http_status`).
  | 'fetch_failed'
  // `deleteFor` removed what it could and at least one file refused to go.
  | 'delete_failed';

export class PhotoAssetError extends Error {
  readonly reason: PhotoAssetRejection;
  /** Only set by `deleteFor`: how many files WERE removed before one refused. */
  readonly removed: number;
  constructor(reason: PhotoAssetRejection, removed = 0) {
    // The message is the code and nothing else: no URL, no host, no guest.
    super(`photo asset not stored: ${reason}`);
    this.name = 'PhotoAssetError';
    this.reason = reason;
    this.removed = removed;
  }
}

export interface PhotoAssetStore {
  /**
   * Downloads `imageUrl`, validates it and writes it to disk under a name
   * derived from `jobId` and from the SNIFFED type. Resolves to the public path
   * (`/photos/<jobId>.<ext>`); rejects with a `PhotoAssetError`.
   */
  fetchAndStore(jobId: string, imageUrl: string): Promise<string>;

  /**
   * PHO-03 delete half: removes every file this store may have written for
   * `jobId` — the final file under any of the four allowed extensions and any
   * half-written `.part` temp file — and returns how many were removed.
   *
   * It is a CLEAN-UP path, so it never throws for a bad argument: a job id that
   * does not match the write-side shape removes nothing and returns 0 (T-15-13;
   * the same pattern as the write side runs BEFORE the id is joined to a path).
   * It DOES throw `PhotoAssetError('delete_failed')`, after attempting every
   * candidate, when a file exists and refuses to go — carrying `removed`, so the
   * caller can still report what did go.
   *
   * The caller must run it AFTER the database commit that dropped the row.
   * An `unlink` has no rollback; run before the commit, a failed transaction
   * leaves a row pointing at bytes that are gone.
   */
  deleteFor(jobId: string): number;
}

export interface PhotoAssetStoreOptions {
  dir: string;
  maxBytes: number;
  timeoutMs: number;
  maxRedirects: number;
  allowedHosts: readonly string[];
  fetchImpl?: typeof fetch;
}

/** The only shape a job id may have before it is used as a file name. */
const JOB_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** The extensions `persist()` can choose, taken from the one table the upload path owns. */
const FINAL_EXTENSIONS: ReadonlySet<string> = new Set(Object.values(EXTENSION_FOR_KIND));

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/** Enough bytes to cover the longest signature `sniffImageKind` checks (WEBP). */
const SNIFF_LENGTH = 12;

export function createPhotoAssetStore(opts: PhotoAssetStoreOptions): PhotoAssetStore {
  // Resolved at CALL time, not captured: a test that replaces globalThis.fetch
  // with an egress gate must see this module's requests too.
  const doFetch: typeof fetch = opts.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));

  /** Control 2, applied to the first URL and again to every redirect target. */
  function admit(raw: string): URL {
    const verdict = parseAllowedPhotoUrl(raw, opts.allowedHosts);
    if (!verdict.ok || !isFetchableShareUrl(verdict.url.toString())) {
      throw new PhotoAssetError('url_rejected');
    }
    return verdict.url;
  }

  async function discard(res: Response): Promise<void> {
    try {
      await res.body?.cancel();
    } catch {
      /* the connection is being abandoned; there is nothing to report */
    }
  }

  /** Control 3: manual redirects, the allow-list re-run on each hop. */
  async function fetchThroughGate(imageUrl: string, signal: AbortSignal): Promise<Response> {
    let target = admit(imageUrl);
    for (let hop = 0; hop <= opts.maxRedirects; hop++) {
      let res: Response;
      try {
        res = await doFetch(target.toString(), { redirect: 'manual', signal });
      } catch {
        throw new PhotoAssetError('fetch_failed');
      }
      if (!REDIRECT_STATUSES.has(res.status)) return res;

      const location = res.headers.get('location');
      await discard(res);
      if (!location) throw new PhotoAssetError('http_status');
      if (hop === opts.maxRedirects) throw new PhotoAssetError('too_many_redirects');
      let next: URL;
      try {
        next = new URL(location, target);
      } catch {
        throw new PhotoAssetError('url_rejected');
      }
      target = admit(next.toString());
    }
    throw new PhotoAssetError('too_many_redirects');
  }

  /** Control 4: the ceiling is measured per chunk and the stream cancelled on excess. */
  async function readCapped(res: Response): Promise<Buffer> {
    if (!res.ok) {
      await discard(res);
      throw new PhotoAssetError('http_status');
    }
    // A cheap early refusal when the server declares an oversize body. It is
    // NOT the control: the header is the server's claim, the chunk count below
    // is the measurement.
    const declared = Number(res.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > opts.maxBytes) {
      await discard(res);
      throw new PhotoAssetError('too_large');
    }
    if (!res.body) throw new PhotoAssetError('fetch_failed');

    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > opts.maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new PhotoAssetError('too_large');
        }
        chunks.push(value);
      }
    } catch (err) {
      if (err instanceof PhotoAssetError) throw err;
      throw new PhotoAssetError('fetch_failed');
    }
    return Buffer.concat(chunks, total);
  }

  /** Control 6: temp name + rename, so no partial file ever carries the real name. */
  function persist(jobId: string, ext: string, bytes: Buffer): void {
    const finalName = `${jobId}.${ext}`;
    const tmpPath = path.join(opts.dir, `${finalName}.${randomUUID()}.part`);
    try {
      fs.mkdirSync(opts.dir, { recursive: true, mode: 0o750 });
      // 'wx': never follow or overwrite an existing path under the temp name.
      fs.writeFileSync(tmpPath, bytes, { flag: 'wx', mode: 0o640 });
      // Same directory, same filesystem: the rename is atomic, and it replaces
      // an earlier copy of the same job (the PHO-04 sweeper calls again).
      fs.renameSync(tmpPath, path.join(opts.dir, finalName));
    } catch {
      throw new PhotoAssetError('write_failed');
    } finally {
      try {
        fs.rmSync(tmpPath, { force: true });
      } catch {
        /* best effort, and never allowed to mask the original error */
      }
    }
  }

  /** Every file name `persist()` can have produced for `jobId`. */
  function isAssetOf(jobId: string, name: string): boolean {
    for (const ext of FINAL_EXTENSIONS) {
      if (name === `${jobId}.${ext}`) return true;
    }
    // `<jobId>.<ext>.<uuid>.part`. A job id holds no dot, so the first segment
    // IS the id: `job-1` can never claim `job-10.jpg.<uuid>.part`.
    return name.endsWith('.part') && name.startsWith(`${jobId}.`);
  }

  return {
    deleteFor(jobId: string): number {
      if (!JOB_ID_RE.test(jobId)) return 0;

      let names: string[];
      try {
        names = fs.readdirSync(opts.dir);
      } catch (err) {
        // No directory yet means nothing was ever written: that is "0 removed",
        // not a failure. Anything else (permissions) is one.
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return 0;
        throw new PhotoAssetError('delete_failed');
      }

      let removed = 0;
      let failed = 0;
      for (const name of names) {
        if (!isAssetOf(jobId, name)) continue;
        try {
          fs.rmSync(path.join(opts.dir, name), { force: true });
          removed++;
        } catch {
          failed++;
        }
      }
      if (failed > 0) throw new PhotoAssetError('delete_failed', removed);
      return removed;
    },

    async fetchAndStore(jobId: string, imageUrl: string): Promise<string> {
      if (!JOB_ID_RE.test(jobId)) throw new PhotoAssetError('bad_job_id');

      const res = await fetchThroughGate(imageUrl, AbortSignal.timeout(opts.timeoutMs));
      const bytes = await readCapped(res);

      // Control 5, BEFORE the first write. The extension is chosen from the
      // sniffed kind through the same table the upload path uses; the URL's
      // own extension plays no part.
      const kind = sniffImageKind(bytes.subarray(0, SNIFF_LENGTH));
      if (!kind) throw new PhotoAssetError('not_an_image');
      const ext = EXTENSION_FOR_KIND[kind];

      persist(jobId, ext, bytes);
      return `${PHOTO_ROUTE_PREFIX}${jobId}.${ext}`;
    },
  };
}

/**
 * Runs a delete over many job ids, one `try/catch` PER id, and returns the two
 * numbers every log line about a deletion carries.
 *
 * One function for all three delete routes so the loop, the catch and the shape
 * of the counts cannot drift apart. It takes the removal as a callback rather
 * than a store so each route keeps the literal `photoAssets.deleteFor(...)` at
 * its own call site, where the "after the DB commit" ordering is readable.
 *
 * A throwing id never stops the loop (T-15-14): the rows are already gone, and
 * the remaining photographs are exactly as private as the failed one.
 * `removed` counts files, `failed` counts job ids that refused; for a job id
 * that fails part way, the files that did go still count as removed.
 */
export function removeAssetFiles(
  jobIds: readonly string[],
  remove: (jobId: string) => number,
): { removed: number; failed: number } {
  let removed = 0;
  let failed = 0;
  for (const jobId of jobIds) {
    try {
      removed += remove(jobId);
    } catch (err) {
      failed++;
      if (err instanceof PhotoAssetError) removed += err.removed;
    }
  }
  return { removed, failed };
}
