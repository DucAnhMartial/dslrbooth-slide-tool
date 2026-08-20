import { describe, it, expect } from 'vitest';
import { resolveCaptions } from '../src/display/resolveCaptions';
import { DEFAULT_EVENT_CONFIG } from '../src/state/localStore';
import type { EventConfig } from '../src/types';

/**
 * D999.2-15/D999.2-16: the wire projection for captions.
 *
 * The point of resolving here rather than in the page is that there is
 * exactly ONE implementation of D999.2-04's inheritance rule. These cases pin
 * that, plus the two properties that are easy to lose in a later edit: a
 * disabled caption is ABSENT rather than flagged, and the output is stable
 * enough for buildSnapshot()'s serialised-diff broadcast.
 */
function cfg(over: Partial<EventConfig> = {}): EventConfig {
  return { ...DEFAULT_EVENT_CONFIG, id: 'evt', name: 'Sự kiện', ...over } as EventConfig;
}

describe('resolveCaptions — inheritance (D999.2-04)', () => {
  it('fills every absent member from the event, so the page never falls back', () => {
    const out = resolveCaptions(cfg({
      captionPosition: 'top-right', fontChoice: 'lora',
      captionItems: [{ text: 'Chỉ có chữ' }],
    }));
    expect(out).toEqual([{ text: 'Chỉ có chữ', position: 'top-right', weight: 1, font: 'lora', size: 100, css: '' }]);
  });

  it('lets an item override the event without touching its siblings', () => {
    const out = resolveCaptions(cfg({
      captionPosition: 'bottom-left', fontChoice: 'system-ui',
      captionItems: [
        { text: 'Theo sự kiện' },
        { text: 'Tự quyết', position: 'middle-center', font: 'lora', size: 150, weight: 4, css: 'opacity:.8' },
      ],
    }));
    expect(out[0].position).toBe('bottom-left');
    expect(out[1]).toEqual({ text: 'Tự quyết', position: 'middle-center', weight: 4, font: 'lora', size: 150, css: 'opacity:.8' });
  });

  it('falls back to a supported face when the event font is not one of the three', () => {
    const out = resolveCaptions(cfg({ fontChoice: 'Comic Sans MS', captionItems: [{ text: 'Câu' }] }));
    expect(out[0].font).toBe('system-ui');
  });
});

describe('resolveCaptions — the empty list still means the template (D999.2-01)', () => {
  it('derives items from guestNameTemplate lines, trimmed and blank-stripped, in order', () => {
    const out = resolveCaptions(cfg({
      captionItems: [],
      guestNameTemplate: 'Chúc mừng {guest_name}\n\n   Rực rỡ quá   \nCảm ơn bạn\n',
      captionPosition: 'bottom-center',
    }));
    expect(out.map((c) => c.text)).toEqual(['Chúc mừng {guest_name}', 'Rực rỡ quá', 'Cảm ơn bạn']);
    // Both branches must produce the SAME wire shape, or the page would need
    // a fallback branch of its own — the drift this projection exists to stop.
    expect(out.every((c) => c.position === 'bottom-center' && c.weight === 1 && c.size === 100)).toBe(true);
  });

  it('prefers the item list once one exists', () => {
    const out = resolveCaptions(cfg({
      guestNameTemplate: 'Dòng cũ không còn dùng',
      captionItems: [{ text: 'Danh sách mới' }],
    }));
    expect(out.map((c) => c.text)).toEqual(['Danh sách mới']);
  });
});

describe('resolveCaptions — disabled means not delivered (D999.2-16)', () => {
  it('omits a disabled caption entirely rather than flagging it', () => {
    const out = resolveCaptions(cfg({
      captionItems: [
        { text: 'Đang bật' },
        { text: 'BÍ MẬT CHƯA CÔNG BỐ', enabled: false },
        { text: 'Cũng đang bật', enabled: true },
      ],
    }));
    expect(out.map((c) => c.text)).toEqual(['Đang bật', 'Cũng đang bật']);
    // The slides view is on a public hostname: "switched off" has to mean
    // "not transmitted", not "not displayed".
    expect(JSON.stringify(out)).not.toContain('BÍ MẬT');
  });

  it('still shows the guest name when every caption is switched off', () => {
    const out = resolveCaptions(cfg({
      captionPosition: 'middle-center',
      captionItems: [{ text: 'Tắt', enabled: false }, { text: 'Cũng tắt', enabled: false }],
    }));
    expect(out).toEqual([{ text: '{guest_name}', position: 'middle-center', weight: 1, font: 'system-ui', size: 100, css: '' }]);
  });

  it('falls back the same way for an event with no captions and no template', () => {
    expect(resolveCaptions(cfg({ captionItems: [], guestNameTemplate: '   \n\n  ' }))[0].text).toBe('{guest_name}');
  });
});

describe('resolveCaptions — stable output for the serialised-diff broadcast', () => {
  it('produces byte-identical JSON for the same config, so a poll tick cannot flood the TVs', () => {
    const c = cfg({
      captionMode: 'random',
      captionItems: [{ text: 'Một', weight: 5 }, { text: 'Hai', weight: 1 }],
    });
    const first = JSON.stringify(resolveCaptions(c));
    for (let i = 0; i < 25; i += 1) expect(JSON.stringify(resolveCaptions(c))).toBe(first);
    // Weight is CARRIED, never expanded into a repeated list here — expanding
    // it would still be stable, but it would put a random-mode concept into a
    // projection the sequential renderer also reads.
    expect(resolveCaptions(c)).toHaveLength(2);
  });
});
