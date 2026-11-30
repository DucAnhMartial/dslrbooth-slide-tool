import type { BoothRuntime } from '../../src/booth/boothRuntime';

/**
 * The runtime stub every CMS test that is not about booths wants: no booth
 * has a running queue, and refresh() does nothing. `test/cms-booths.test.ts`
 * and `test/cms-booth-release.test.ts` drive the real thing.
 *
 * Kept under the name `BOOTH_LINK` so a single grep still finds every real
 * router factory call supplying its fourth argument.
 */
export const BOOTH_LINK = { all: () => [], refresh: () => {} } as unknown as BoothRuntime;

/** The booth runtime stub for CMS routers: event open/close/link only needs refresh(). */
export const NOOP_RUNTIME = BOOTH_LINK;
