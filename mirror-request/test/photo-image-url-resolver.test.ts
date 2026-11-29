import { describe, it, expect, vi, afterEach } from 'vitest';
import logger from '../src/logging/logger';
import { extractDirectImageUrl, isFetchableShareUrl, resolveDirectImageUrl } from '../src/display/imageUrlResolver';

// ---------------------------------------------------------------------------
// dslrBooth's `param2` is a SHARE PAGE, not an image.
//
// `queueService.ts:896` has said so since Phase 7 — "param2 = the shared URL
// e.g. https://fotoshare.co/i/1t1vcs3" — and Phase 8's D-10 stored exactly
// that string, then Phase 8's room screen put it in an `<img src>`. Measured
// against the operator's own booth on 2026-08-13:
//
//   https://fotoshare.co/i/3knbmax          -> text/html, 16580 bytes
//   https://cdn-bz-op.fotoshare.co/...jpg   -> image/jpeg, 314868 bytes
//
// The browser fetches the first, gets HTML, and draws a broken image. One
// field was being asked to serve two contradictory purposes: the guest's
// notification wants a PAGE they can open and download from, and the wall
// wants a FILE. Both are right; they are not the same string.
//
// The direct URL is already on the share page, in `og:image` — the tag that
// exists precisely so a machine can find the picture. This module extracts
// it. The extraction is separated from the fetching so it can be tested
// against fixture HTML rather than against a live third-party host, which
// would make this suite fail whenever someone's wifi did.
// ---------------------------------------------------------------------------

const REAL_SHARE_PAGE_HEAD = `<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta property="og:image" content="https://cdn-bz-op.fotoshare.co/b/833cf/-Ozk5IGXQWGPycmUJiEh/20260813_135523_092_1x.jpg">
    <meta property="og:image:width" content="600">
    <meta property="og:image:height" content="1800">
</head>`;

describe('extractDirectImageUrl — finding the picture on a share page', () => {
  it('pulls og:image out of the real fotoshare markup', () => {
    expect(extractDirectImageUrl(REAL_SHARE_PAGE_HEAD)).toBe(
      'https://cdn-bz-op.fotoshare.co/b/833cf/-Ozk5IGXQWGPycmUJiEh/20260813_135523_092_1x.jpg',
    );
  });

  it('accepts single quotes and reversed attribute order', () => {
    // No promise is made about a third party's exact markup. `content` before
    // `property` is legal HTML and a template change away.
    const html = `<meta content='https://cdn.example/a.jpg' property='og:image'>`;
    expect(extractDirectImageUrl(html)).toBe('https://cdn.example/a.jpg');
  });

  it('falls back to twitter:image when og:image is absent', () => {
    const html = `<meta name="twitter:image" content="https://cdn.example/b.png">`;
    expect(extractDirectImageUrl(html)).toBe('https://cdn.example/b.png');
  });

  it('returns undefined when the page advertises no image at all', () => {
    expect(extractDirectImageUrl('<html><head><title>hi</title></head></html>')).toBeUndefined();
  });

  it('refuses a non-http(s) og:image rather than putting it in an src', () => {
    // `javascript:` and `data:` in an og:image are not a real fotoshare
    // concern; they are what a compromised or spoofed share host would use,
    // and this value ends up in an `<img src>` on every television.
    for (const bad of ['javascript:alert(1)', 'data:image/svg+xml;base64,AAAA', 'file:///etc/passwd']) {
      expect(extractDirectImageUrl(`<meta property="og:image" content="${bad}">`)).toBeUndefined();
    }
  });

  it('resolves a relative og:image against the page it came from, still refusing non-http(s)', () => {
    const base = 'https://share.example/p/abc';
    expect(extractDirectImageUrl('<meta property="og:image" content="/img/a.jpg">', base)).toBe(
      'https://share.example/img/a.jpg',
    );
    expect(extractDirectImageUrl('<meta property="og:image" content="//cdn.example/b.jpg">', base)).toBe(
      'https://cdn.example/b.jpg',
    );
    expect(extractDirectImageUrl('<meta property="og:image" content="javascript:alert(1)">', base)).toBeUndefined();
    // Without a base a relative value cannot be placed, so it is refused as before.
    expect(extractDirectImageUrl('<meta property="og:image" content="/img/a.jpg">')).toBeUndefined();
  });

  it('ignores an empty content attribute', () => {
    expect(extractDirectImageUrl('<meta property="og:image" content="">')).toBeUndefined();
  });
});

describe('isFetchableShareUrl — what this service is willing to go and get', () => {
  it('accepts an ordinary https share link', () => {
    expect(isFetchableShareUrl('https://fotoshare.co/i/3knbmax')).toBe(true);
  });

  it('accepts http, because a booth on a LAN may not have TLS', () => {
    expect(isFetchableShareUrl('http://fotoshare.co/i/3knbmax')).toBe(true);
  });

  it('refuses schemes that are not http(s)', () => {
    for (const bad of ['file:///etc/passwd', 'ftp://x/y', 'javascript:alert(1)', 'data:text/html,x']) {
      expect(isFetchableShareUrl(bad)).toBe(false);
    }
  });

  it('refuses loopback and link-local hosts', () => {
    // SSRF: this URL arrives from the Agent, and the service fetches it
    // server-side from inside the venue LAN. A share link pointing at
    // 127.0.0.1 or 169.254.169.254 would make this service fetch its own
    // internals on someone else's behalf.
    for (const bad of [
      'http://127.0.0.1/x',
      'http://localhost/x',
      'http://[::1]/x',
      'http://169.254.169.254/latest/meta-data/',
      'http://0.0.0.0/x',
    ]) {
      expect(isFetchableShareUrl(bad)).toBe(false);
    }
  });

  it('refuses private ranges', () => {
    for (const bad of ['http://10.0.0.5/x', 'http://192.168.12.100/x', 'http://172.16.4.4/x']) {
      expect(isFetchableShareUrl(bad)).toBe(false);
    }
  });

  it('refuses a malformed URL rather than throwing', () => {
    expect(isFetchableShareUrl('not a url')).toBe(false);
    expect(isFetchableShareUrl('')).toBe(false);
  });

  // -------------------------------------------------------------------------
  // Non-vacuity: the guard must not be "refuse everything".
  // -------------------------------------------------------------------------

  it('accepts the public CDN host the real photos actually live on', () => {
    expect(isFetchableShareUrl('https://cdn-bz-op.fotoshare.co/b/833cf/x/y_1x.jpg')).toBe(true);
  });
});

describe('isFetchableShareUrl — IPv6 and CGNAT forms of private addresses', () => {
  it('refuses v4-mapped private v4, unspecified, ULA, link-local v6 and 100.64/10', () => {
    for (const bad of [
      'http://[::ffff:127.0.0.1]/x',
      'http://[::ffff:10.0.0.5]/x',
      'http://[::ffff:a9fe:a9fe]/x',
      'http://[::]/x',
      'http://[fc00::1]/x',
      'http://[fd12:3456::1]/x',
      'http://[fe80::1]/x',
      'http://[febf::1]/x',
      'http://100.64.0.1/x',
      'http://100.127.255.255/x',
    ]) {
      expect(isFetchableShareUrl(bad), bad).toBe(false);
    }
  });

  it('still accepts public v4, public v4-mapped and global v6', () => {
    for (const ok of ['http://100.63.0.1/x', 'http://100.128.0.1/x', 'http://[::ffff:8.8.8.8]/x', 'http://[2606:4700::1111]/x']) {
      expect(isFetchableShareUrl(ok), ok).toBe(true);
    }
  });
});

describe('resolveDirectImageUrl — redirects and body size', () => {
  const OG = '<head><meta property="og:image" content="https://cdn.example/p.jpg"></head>';

  it('refuses a redirect to a loopback address without fetching it', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/admin' } }),
    );
    await expect(resolveDirectImageUrl('https://share.example/i/abc', { fetchImpl: fetchImpl as never })).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][1]).toMatchObject({ redirect: 'manual' });
  });

  it('follows a public redirect to the share page', async () => {
    const fetchImpl = vi.fn(async (u: string) =>
      u === 'https://share.example/i/abc'
        ? new Response(null, { status: 301, headers: { location: '/i/abc/' } })
        : new Response(OG, { status: 200, headers: { 'content-type': 'text/html' } }),
    );
    await expect(resolveDirectImageUrl('https://share.example/i/abc', { fetchImpl: fetchImpl as never })).resolves.toBe(
      'https://cdn.example/p.jpg',
    );
    expect(fetchImpl.mock.calls[1][0]).toBe('https://share.example/i/abc/');
  });

  it('gives up after too many redirects', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'https://share.example/again' } }));
    await expect(resolveDirectImageUrl('https://share.example/i/abc', { fetchImpl: fetchImpl as never })).resolves.toBeUndefined();
    expect(fetchImpl.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it('reads no more than the cap of a 10 MB body', async () => {
    const chunk = new Uint8Array(64 * 1024).fill(0x20);
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode(OG));
      },
      pull(c) {
        if (pulled >= 10 * 1024 * 1024) return c.close();
        pulled += chunk.byteLength;
        c.enqueue(chunk);
      },
    });
    const fetchImpl = vi.fn(async () => new Response(body, { status: 200, headers: { 'content-type': 'text/html' } }));
    await expect(resolveDirectImageUrl('https://share.example/i/abc', { fetchImpl: fetchImpl as never })).resolves.toBe(
      'https://cdn.example/p.jpg',
    );
    // 256 KB cap plus at most a little stream read-ahead.
    expect(pulled).toBeLessThanOrEqual(512 * 1024);
  });
});

describe('resolveDirectImageUrl — logs name the host, never the share path', () => {
  afterEach(() => vi.restoreAllMocks());

  it('keeps the photo token out of every warning', async () => {
    const warned: string[] = [];
    // labelLogger() children resolve their level methods through this logger.
    vi.spyOn(logger, 'warn').mockImplementation(((message: string) => {
      warned.push(String(message));
      return logger;
    }) as never);
    const url = 'https://share.example/i/SECRETTOKEN';
    const answers: Array<() => Promise<Response>> = [
      async () => new Response('nope', { status: 404 }),
      async () => new Response('<html></html>', { status: 200 }),
      async () => new Response(null, { status: 302, headers: { location: 'http://10.0.0.1/' } }),
      async () => {
        throw new Error('network down');
      },
    ];
    for (const answer of answers) {
      await resolveDirectImageUrl(url, { fetchImpl: answer as never });
    }
    await resolveDirectImageUrl('http://127.0.0.1/i/SECRETTOKEN');

    expect(warned).toHaveLength(5);
    for (const line of warned) expect(line).not.toContain('SECRETTOKEN');
    expect(warned[0]).toContain('share.example');
  });
});
