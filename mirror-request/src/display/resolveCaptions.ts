import type { EventConfig, ResolvedCaption, CaptionFont, CaptionItem } from '../types';

/**
 * D999.2-15/D999.2-16: turn the stored caption list into what the wire
 * carries.
 *
 * This runs on the SERVER, once per snapshot build, and it is the only place
 * the inheritance rule in D999.2-04 is applied. The alternative — shipping the
 * raw list and letting each page fall back — would put the same rule in two
 * renderers that must never disagree, which is the drift slidesPage.ts's own
 * header calls out. It would also ship the text of captions the operator
 * switched off to a page that is now published on a public hostname.
 *
 * Deliberately pure and deliberately stable: buildSnapshot() broadcasts on a
 * SERIALISED DIFF, so a resolver that reordered, re-rolled or re-timestamped
 * anything would re-serialise on every tick and flood every connected screen
 * at the poll rate. Given the same config it must produce byte-identical
 * output, which is why weight is carried to the page rather than expanded
 * into a repeated list here.
 */
const FALLBACK_TEXT = '{guest_name}';

function isCaptionFont(value: string): value is CaptionFont {
  return value === 'system-ui' || value === 'be-vietnam-pro' || value === 'lora';
}

export function resolveCaptions(cfg: EventConfig): ResolvedCaption[] {
  const eventFont: CaptionFont = isCaptionFont(cfg.fontChoice) ? cfg.fontChoice : 'system-ui';

  // D999.2-01: an empty list means the operator has not opened the repeater
  // yet, so the newline template is still the source of truth. Both branches
  // produce the same wire shape, so the page needs no fallback branch of its
  // own.
  const source: CaptionItem[] = cfg.captionItems.length > 0
    ? cfg.captionItems
    : cfg.guestNameTemplate
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((text) => ({ text }));

  const resolved: ResolvedCaption[] = source
    .filter((item) => item.enabled !== false)
    .map((item) => ({
      text: item.text,
      position: item.position ?? cfg.captionPosition,
      weight: item.weight ?? 1,
      font: item.font ?? eventFont,
      size: item.size ?? 100,
      css: item.css ?? '',
    }));

  // The same fallback the page has always had, moved server-side with the
  // rest of the rule: an event whose every caption is disabled or blank still
  // shows the guest's name rather than nothing at all.
  if (resolved.length === 0) {
    return [{ text: FALLBACK_TEXT, position: cfg.captionPosition, weight: 1, font: eventFont, size: 100, css: '' }];
  }
  return resolved;
}
