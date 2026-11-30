import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';

// Review findings on the multi-event store (wave B, 2026-11-30).
let dir: string;
let store: LocalStore;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'multi-event-review-'));
  store = new LocalStore(path.join(dir, 'store.sqlite'));
});
afterEach(() => {
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('multi-event review fixes', () => {
  it('a booth-scoped store files photos under its own event, never the global active event', () => {
    const a = store.createEvent({ name: 'A' });
    const b = store.createEvent({ name: 'B' });
    store.setActiveEvent(a.id);
    expect(store.forBooth('b2', b.id).getActiveEventId()).toBe(b.id);
    expect(store.getActiveEventId()).toBe(a.id); // the root store is unchanged
  });

  it('ensureDefaultBooth does not crash when the old active event already has another booth', () => {
    const a = store.createEvent({ name: 'A' });
    store.setActiveEvent(a.id);
    const x = store.createBooth('X');
    store.attachBooth(x.id, a.id);
    expect(() => store.ensureDefaultBooth('legacy-token')).not.toThrow();
    const def = store.listBooths().find((bth) => bth.id === 'default');
    expect(def?.eventId).toBeNull();
    expect(store.findBoothByToken('legacy-token')?.id).toBe('default');
  });

  it('event codes are trimmed on link and on intake; an empty code links nothing', () => {
    const a = store.createEvent({ name: 'A' });
    store.linkEventToEts(a.id, '  EVT01 ');
    store.openEvent(a.id, 1_000);
    expect(store.resolveIntakeEvent('EVT01', 2_000)).toBe(a.id);
    expect(store.resolveIntakeEvent(' EVT01\n', 2_000)).toBe(a.id);

    const b = store.createEvent({ name: 'B' });
    store.linkEventToEts(b.id, '   ');
    store.openEvent(b.id, 1_000);
    expect(store.resolveIntakeEvent('', 2_000)).toBeUndefined();
    expect(store.resolveIntakeEvent(null, 2_000)).toBeUndefined();
  });
});
