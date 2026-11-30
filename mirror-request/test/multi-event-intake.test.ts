import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../src/state/localStore';

// Multi-event intake (spec 5.1-5.2): a ticket gets a queue_job only when its
// ets_event_code is linked to a CMS event that is open, and the ticket was
// received at or after that event's first opening. Every other ticket is
// stored with no job, and is never enqueued later (processed_id).

function reg(id: string, receivedAt: number, code: string | null) {
  return {
    id,
    name: 'Intake Guest',
    email: `${id}@example.com`,
    phone: '',
    mode: 'print',
    registered_at: '2026-11-30 10:00:00.000000',
    ets_event_code: code,
    received_at: receivedAt,
    queued_at: receivedAt,
  };
}

describe('LocalStore event intake gate', () => {
  let dir: string;
  let store: LocalStore;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'multi-event-intake-'));
    store = new LocalStore(path.join(dir, 'test.sqlite'));
  });

  afterEach(() => {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // QueueJob does not type event_id yet; read the column straight off the row.
  const jobEvent = (id: string) => (store.getJob(id) as { event_id?: string | null } | undefined)?.event_id;

  it('a ticket of a linked open event received after opening gets a job carrying the event id', () => {
    const ev = store.createEvent({ name: 'A' });
    store.linkEventToEts(ev.id, 'EVTA');
    store.openEvent(ev.id, 1000);

    const result = store.ingestRegistration(reg('R1', 2000, 'EVTA'), { etsEventCode: 'EVTA' });

    expect(result).toEqual({ enqueued: true, eventId: ev.id });
    expect(jobEvent('R1')).toBe(ev.id);
  });

  it('a ticket received while the event is closed gets no job, and none after reopening', () => {
    const ev = store.createEvent({ name: 'A' });
    store.linkEventToEts(ev.id, 'EVTA');
    store.openEvent(ev.id, 1000);
    store.closeEvent(ev.id);

    const result = store.ingestRegistration(reg('R1', 2000, 'EVTA'), { etsEventCode: 'EVTA' });
    store.openEvent(ev.id, 3000);
    // Both ingestion paths skip a processed id before ingesting (the processed_id door).
    if (!store.isProcessed('R1')) store.ingestRegistration(reg('R1', 2000, 'EVTA'), { etsEventCode: 'EVTA' });

    expect(result).toEqual({ enqueued: false });
    expect(store.getJob('R1')).toBeUndefined();
    expect(store.getRegistration('R1')).toBeDefined();
    expect(store.isProcessed('R1')).toBe(true);
  });

  it('a ticket received before the first opening gets no job', () => {
    const ev = store.createEvent({ name: 'A' });
    store.linkEventToEts(ev.id, 'EVTA');
    store.openEvent(ev.id, 5000);

    const result = store.ingestRegistration(reg('R1', 4000, 'EVTA'), { etsEventCode: 'EVTA' });

    expect(result.enqueued).toBe(false);
    expect(store.getJob('R1')).toBeUndefined();
  });

  it('reopening keeps the first cut-off', () => {
    const ev = store.createEvent({ name: 'A' });
    store.linkEventToEts(ev.id, 'EVTA');
    store.openEvent(ev.id, 1000);
    store.closeEvent(ev.id);
    store.openEvent(ev.id, 3000);

    const result = store.ingestRegistration(reg('R1', 2000, 'EVTA'), { etsEventCode: 'EVTA' });

    expect(result).toEqual({ enqueued: true, eventId: ev.id });
    expect(store.getOpenEvents()).toEqual([{ id: ev.id, name: 'A', etsEventCode: 'EVTA' }]);
  });

  it('a ticket with no event code or an unlinked code is stored with no job', () => {
    const ev = store.createEvent({ name: 'A' });
    store.linkEventToEts(ev.id, 'EVTA');
    store.openEvent(ev.id, 1000);

    expect(store.ingestRegistration(reg('R1', 2000, null), { etsEventCode: null }).enqueued).toBe(false);
    expect(store.ingestRegistration(reg('R2', 2000, 'OTHER'), { etsEventCode: 'OTHER' }).enqueued).toBe(false);

    expect(store.getJob('R1')).toBeUndefined();
    expect(store.getJob('R2')).toBeUndefined();
    expect(store.getRegistration('R1')).toBeDefined();
    expect(store.getRegistration('R2')?.ets_event_code).toBe('OTHER');
  });

  it("two events: each ticket's job carries its own event id", () => {
    const a = store.createEvent({ name: 'A' });
    const b = store.createEvent({ name: 'B' });
    store.linkEventToEts(a.id, 'EVTA');
    store.linkEventToEts(b.id, 'EVTB');
    store.openEvent(a.id, 1000);
    store.openEvent(b.id, 1000);

    store.ingestRegistration(reg('RA', 2000, 'EVTA'), { etsEventCode: 'EVTA' });
    store.ingestRegistration(reg('RB', 2000, 'EVTB'), { etsEventCode: 'EVTB' });

    expect(jobEvent('RA')).toBe(a.id);
    expect(jobEvent('RB')).toBe(b.id);
  });

  it('linking a code already linked to another event throws', () => {
    const a = store.createEvent({ name: 'A' });
    const b = store.createEvent({ name: 'B' });
    store.linkEventToEts(a.id, 'EVTA');

    expect(() => store.linkEventToEts(b.id, 'EVTA')).toThrow('ets_event_code already linked');
    expect(() => store.linkEventToEts(a.id, 'EVTA')).not.toThrow();
    store.linkEventToEts(a.id, null);
    expect(() => store.linkEventToEts(b.id, 'EVTA')).not.toThrow();
  });

  it('without routing the legacy path still enqueues with a NULL event', () => {
    const result = store.ingestRegistration(reg('R1', 2000, null));

    expect(result).toEqual({ enqueued: true });
    expect(store.getJob('R1')?.status).toBe('queued');
    expect(jobEvent('R1')).toBeNull();
  });
});
