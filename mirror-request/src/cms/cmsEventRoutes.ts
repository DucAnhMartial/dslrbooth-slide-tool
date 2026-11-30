import { Router, Request, Response, NextFunction } from 'express';
import type { EtsEvent, EtsEventCatalog } from '../ingestion/etsEventCatalog';
import { labelLogger } from '../logging/logger';
import { getConfig } from '../config';
import { handleAssetUpload, isStoredAssetUrl } from './uploadHandler';
import { photoAssetsFromConfig } from './cmsPhotoRoutes';
import { removeAssetFiles, type PhotoAssetStore } from '../photos/photoAssetStore';
import {
  renderCmsEventListPage,
  renderCmsEventCreatePage,
  renderCmsEventFormPage,
  renderCmsOpenCloseConfirmPage,
  renderCmsRejectWaitingConfirmPage,
  renderCmsDeleteConfirmPage,
  FONT_CHOICES,
  LAYOUT_STYLES,
  FIELD_CAPS,
  PHOTO_COUNT_RANGE,
  BACKGROUND_OVERLAY_RANGE,
  PHOTO_DURATION_RANGE,
  CAPTION_ITEM_CAPS,
  CAPTION_WEIGHT_RANGE,
  CAPTION_SIZE_RANGE,
  CAPTION_FONTS,
  CAPTION_POSITIONS,
  SAVE_ERROR,
  ETS_CODE_TAKEN,
  ETS_CODE_UNKNOWN,
  ETS_LIST_UNAVAILABLE,
  EVENT_IN_USE,
  NO_ETS_CODE,
  ETS_CODE_MAX,
} from './cmsEventPages';
import type { EventConfig, CaptionItem } from '../types';
import type { EventSummary, EventUpdatePatch } from '../state/localStore';
import type { BoothRuntime } from '../booth/boothRuntime';

const log = labelLogger('cms');

/**
 * The narrowest view of LocalStore these routes need — the same
 * router-as-factory discipline `statusRoute.ts` applies with `StatusQueue` /
 * `StatusAgent`. `LocalStore` satisfies this structurally, so `index.ts`
 * passes it unchanged, while a test can drive these routes against a fake.
 *
 * Note what is absent: no queue MUTATION, no booth-state method, no
 * registration method. D-01 puts the FIFO queue and the Agent routing built
 * in Phases 1-7 outside this phase's blast radius, and this interface is
 * where that boundary is enforced rather than merely intended — a CMS route
 * cannot enqueue, requeue, complete or fail a job because it was never handed
 * a way to.
 *
 * Opening or closing an event changes intake and dispatch only through the
 * event row and `runtime.refresh()`. The one queue write is
 * `rejectQueuedJobs`, which can only fail an event's still-`queued` jobs
 * (spec §5.2) — never dispatch, requeue or touch a job already in flight.
 */
export interface CmsEventStore {
  createEvent(input: { name: string }): EventSummary;
  updateEvent(id: string, patch: EventUpdatePatch): boolean;
  // Read BEFORE deleteEvent: its transaction removes the photo rows and answers
  // only a COUNT, while the files on disk are named after the job ids (PHO-03).
  listEventPhotoJobIds(eventId: string): string[];
  deleteEvent(id: string): { deleted: boolean; photosDeleted: number; wasActive: boolean };
  eventInUse(eventId: string): 'open' | 'booth' | 'jobs' | null;
  listEvents(): EventSummary[];
  getEventConfig(id: string): EventConfig | undefined;
  linkEventToEts(eventId: string, rawCode: string | null): void;
  openEvent(eventId: string): void;
  closeEvent(eventId: string): void;
  countEventPhotos(eventId: string): number;
  rejectQueuedJobs(eventId: string): number;
}

/**
 * Where uploaded assets land, and how big one may be. Both default to the
 * process config — the same `opts ?? getConfig()` seam `DisplayServer`'s
 * constructor uses — so `index.ts` needs no new wiring, while a test can point
 * one router at its own temporary directory instead of the real one.
 */
export interface CmsEventRouteOptions {
  uploadDir?: string;
  maxBytes?: number;
  /** Where the bytes of a deleted event's photos are removed from (PHO-03). */
  photoAssets?: PhotoAssetStore;
  /** ets_web's event list; without it (tests) the code is not checked against ets. */
  etsEvents?: EtsEventCatalog;
}

/**
 * The event-update field vocabulary, and the validation that stands between an
 * operator's browser and what every TV in the room renders (T-08-17).
 *
 * Each entry validates one value and returns either the column value to write
 * or `undefined`, which refuses the whole save. Every cap and every envelope
 * lives in `cmsEventPages.ts` beside the input attribute that advertises it,
 * so the form and the check below cannot state different limits.
 */
type FieldValidator = (raw: unknown) => string | number | null | undefined;

/**
 * An asset URL must be one this service itself minted. `null` (a cleared logo)
 * is allowed; anything else — an absolute URL, a `data:` URL, a
 * `javascript:` URL, a path with segments — is refused outright rather than
 * sanitised, because the accepted set is small enough to state exactly and
 * these strings become an `<img src>` on every screen in the room.
 */
const assetUrlField: FieldValidator = (raw) => {
  if (raw === null || raw === '') return null;
  if (typeof raw !== 'string') return undefined;
  return isStoredAssetUrl(raw) ? raw : undefined;
};

/**
 * A capped free-text field. Emptying it writes NULL, which read-time coalescing
 * resolves back to the shipped default — that is what makes "clear this" mean
 * "go back to the default" rather than "render nothing on the wall".
 */
function textField(cap: number): FieldValidator {
  return (raw) => {
    if (raw === null || raw === '') return null;
    if (typeof raw !== 'string') return undefined;
    const trimmed = raw.trim();
    if (trimmed.length === 0) return null;
    // The cap is applied to what will be STORED and rendered, after trimming,
    // so trailing whitespace cannot be used to smuggle a longer string past a
    // check that ran on the raw value.
    return trimmed.length <= cap ? trimmed : undefined;
  };
}

/** The event name is the one text field that may not be emptied. */
const nameField: FieldValidator = (raw) => {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.length <= FIELD_CAPS.name ? trimmed : undefined;
};

/** A required caption template: unlike ordinary copy, this backs a NOT NULL column. */
const requiredTextField = (cap: number): FieldValidator => (raw) => {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 && trimmed.length <= cap ? trimmed : undefined;
};

/** CSS belongs to the authenticated operator, but is still bounded and must
 * not fetch/import an unbounded remote stylesheet. It is later assigned with
 * style.textContent, never interpolated into the display HTML. */
const customCssField: FieldValidator = (raw) => {
  if (typeof raw !== 'string' || raw.length > FIELD_CAPS.custom_css) return undefined;
  return /@import\b/i.test(raw) ? undefined : raw;
};

/**
 * D999.2-01/D999.2-09/D999.2-14: the whole caption list, validated as ONE
 * value.
 *
 * The form posts a single JSON string, and this returns either the canonical
 * re-serialisation of a fully valid list or `undefined`. `undefined` makes the
 * surrounding save refuse the ENTIRE patch, which is the behaviour every other
 * field here already has and the reason an operator never gets a half-applied
 * event.
 *
 * Two properties are load-bearing and easy to lose in a later edit:
 *
 *   1. What gets stored is what THIS function built, never the caller's
 *      string. Echoing the raw body back into the column would store members
 *      this contract does not name and would preserve whatever whitespace,
 *      key order or duplicate keys the sender chose.
 *   2. `css` is a DECLARATION LIST, so a brace is refused outright. The
 *      renderer wraps the value in a generated rule keyed by item index; a
 *      value containing `}` would close that rule and let one caption restyle
 *      the whole screen. This is not an XSS boundary — style text reaches the
 *      page through textContent (slidesPage.ts:296) — it is a scope boundary,
 *      and it is cheaper to enforce with one character class than to parse CSS.
 */
const captionItemsField: FieldValidator = (raw) => {
  if (typeof raw !== 'string') return undefined;
  const source = raw.trim();
  // An absent or empty box is a valid, meaningful state: D999.2-01 says an
  // empty list falls back to guestNameTemplate.
  if (source === '' || source === '[]') return '[]';
  if (source.length > FIELD_CAPS.caption_items) return undefined;

  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    return undefined;
  }
  if (!Array.isArray(parsed) || parsed.length > CAPTION_ITEM_CAPS.items) return undefined;

  const items: CaptionItem[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return undefined;
    const row = entry as Record<string, unknown>;

    if (typeof row.text !== 'string') return undefined;
    const text = row.text.trim();
    if (text.length === 0 || text.length > CAPTION_ITEM_CAPS.text) return undefined;
    const item: CaptionItem = { text };

    if (row.enabled !== undefined) {
      if (typeof row.enabled !== 'boolean') return undefined;
      item.enabled = row.enabled;
    }
    if (row.position !== undefined) {
      if (!CAPTION_POSITIONS.includes(row.position as (typeof CAPTION_POSITIONS)[number])) return undefined;
      item.position = row.position as CaptionItem['position'];
    }
    if (row.weight !== undefined) {
      if (
        typeof row.weight !== 'number' || !Number.isInteger(row.weight) ||
        row.weight < CAPTION_WEIGHT_RANGE.min || row.weight > CAPTION_WEIGHT_RANGE.max
      ) return undefined;
      item.weight = row.weight;
    }
    if (row.font !== undefined) {
      if (!CAPTION_FONTS.includes(row.font as (typeof CAPTION_FONTS)[number])) return undefined;
      item.font = row.font as CaptionItem['font'];
    }
    if (row.size !== undefined) {
      if (
        typeof row.size !== 'number' || !Number.isInteger(row.size) ||
        row.size < CAPTION_SIZE_RANGE.min || row.size > CAPTION_SIZE_RANGE.max
      ) return undefined;
      item.size = row.size;
    }
    if (row.css !== undefined) {
      if (typeof row.css !== 'string' || row.css.length > CAPTION_ITEM_CAPS.css) return undefined;
      if (/[{}]/.test(row.css)) return undefined;
      if (/@import\b/i.test(row.css)) return undefined;
      const css = row.css.trim();
      if (css) item.css = css;
    }
    items.push(item);
  }

  const canonical = JSON.stringify(items);
  // A backstop, not a gate: the per-item caps already bound the total at
  // roughly 18.2k (25 x (200 text + 500 css + overhead)), inside the 20k
  // budget, so this cannot be reached through input that is legal item by
  // item. It stays because the two sets of caps are separate constants that a
  // later edit can push out of step — caption-items-validator.test.ts pins
  // that relationship, and this line is what makes the drift fail closed.
  return canonical.length <= FIELD_CAPS.caption_items ? canonical : undefined;
};

/**
 * Exactly six hex digits after a `#`, and nothing else.
 *
 * These values are written into CSS custom properties on the room screen, so
 * the accepted grammar is deliberately narrower than CSS's own: `red` and
 * `rgb(0,0,0)` are perfectly valid CSS and are refused here anyway, because a
 * permissive colour parser at this boundary is a CSS-injection surface and a
 * six-digit hex is all the colour picker in the form can produce.
 */
const colorField: FieldValidator = (raw) => {
  if (raw === null || raw === '') return null;
  if (typeof raw !== 'string') return undefined;
  return /^#[0-9a-fA-F]{6}$/.test(raw) ? raw.toLowerCase() : undefined;
};

/** An enumerated value, refused rather than coerced when unknown. */
function enumField(values: readonly string[]): FieldValidator {
  return (raw) => (typeof raw === 'string' && values.includes(raw) ? raw : undefined);
}

/**
 * D9-04: a real JSON boolean, mapped to 1 or 0 — nothing else. The form's
 * `collect()` always submits a genuine boolean for a checkbox input, so a
 * string (`"true"`), a number, or `null` is refused rather than coerced: a
 * permissive parser at this boundary would let a hand-built request write a
 * value the column's domain does not have (T-09-08).
 *
 * This validator must NEVER return `null`. `show_guest_name` and
 * `hero_enabled` are both `INTEGER NOT NULL`, and `updateEvent()` maps
 * `patch[column] ?? null` — a null-yielding validator here would turn a
 * legitimate save into a database constraint error mid-event (T-09-09).
 * Refusing the whole patch (returning `undefined`) is what
 * `validateEventPatch()` treats as "write nothing"; only `1` or `0` reach the
 * database.
 */
const boolField: FieldValidator = (raw) => (typeof raw === 'boolean' ? (raw ? 1 : 0) : undefined);

/**
 * A bounded integer. Out of range is REFUSED, never clamped: a silent clamp
 * leaves the operator's form and the room screen disagreeing about what was
 * saved, and the operator finds out from the wall rather than from the CMS.
 *
 * `null` is not accepted — these two fields always have a value, the form
 * always submits one, and "no photo count" is not a state the screen can
 * render.
 */
function intField(range: { min: number; max: number }): FieldValidator {
  return (raw) => {
    if (typeof raw !== 'number' || !Number.isInteger(raw)) return undefined;
    return raw >= range.min && raw <= range.max ? raw : undefined;
  };
}

const FIELD_VALIDATORS: Record<string, FieldValidator> = {
  name: nameField,
  logo_url: assetUrlField,
  background_url: assetUrlField,
  qr_image_url: assetUrlField,
  color_dominant: colorField,
  color_secondary: colorField,
  color_accent: colorField,
  color_text: colorField,
  color_text_muted: colorField,
  font_choice: enumField(FONT_CHOICES),
  layout_style: enumField(LAYOUT_STYLES),
  idle_heading: textField(FIELD_CAPS.idle_heading),
  idle_sub: textField(FIELD_CAPS.idle_sub),
  qr_cta_text: textField(FIELD_CAPS.qr_cta_text),
  photo_count: intField(PHOTO_COUNT_RANGE),
  photo_duration_ms: intField(PHOTO_DURATION_RANGE),
  background_overlay: intField(BACKGROUND_OVERLAY_RANGE),
  show_guest_name: boolField,
  hero_enabled: boolField,
  guest_name_template: requiredTextField(FIELD_CAPS.guest_name_template),
  caption_position: enumField(['top-left', 'top-center', 'top-right', 'middle-left', 'middle-center', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right']),
  photo_fit: enumField(['contain', 'cover', 'contain_blur']),
  caption_mode: enumField(['sequential', 'random']),
  caption_items: captionItemsField,
  custom_css: customCssField,
};

/**
 * Validates one whole save. Refuses the ENTIRE patch when any field is
 * invalid, rather than dropping the bad field and writing the rest: a save
 * that silently discarded one value would leave the operator looking at a form
 * that disagrees with the screen, mid-event, with no error to explain it.
 */
export function validateEventPatch(
  raw: Record<string, unknown>,
): { ok: true; patch: EventUpdatePatch } | { ok: false } {
  const patch: EventUpdatePatch = {};
  for (const [key, value] of Object.entries(raw)) {
    const validator = FIELD_VALIDATORS[key];
    // An unknown key is ignored, never written — the writable column set is
    // this table plus localStore's own allow-list, and neither is derived from
    // the request.
    if (!validator) continue;
    const validated = validator(value);
    if (validated === undefined) return { ok: false };
    (patch as Record<string, string | number | null>)[key] = validated;
  }
  return { ok: true, patch };
}

/**
 * The session-gated half of the CMS. Mounted by `createCmsRouter` AFTER
 * `requireSession()`, so nothing here re-checks authentication — the
 * ordering in the parent router is the control.
 *
 * Page routes render HTML; every mutation is a JSON POST under /api/. The
 * split is deliberate: the pages are progressive-enhancement shells and the
 * mutations are the contract the tests drive.
 */
export function createCmsEventRoutes(
  store: CmsEventStore,
  runtime: Pick<BoothRuntime, 'refresh'>,
  opts: CmsEventRouteOptions = {},
): ReturnType<typeof Router> {
  const router = Router();
  const uploadDir = opts.uploadDir ?? getConfig().CMS_UPLOAD_DIR;
  const maxBytes = opts.maxBytes ?? getConfig().CMS_UPLOAD_MAX_BYTES;
  const photoAssets = opts.photoAssets ?? photoAssetsFromConfig();

  function renderList(res: Response): void {
    res.type('html').send(
      renderCmsEventListPage({ events: store.listEvents() }),
    );
  }

  // `/` and `/events` are the same page. The operator lands on the event
  // library after login rather than on a separate dashboard, because the
  // library IS the dashboard — every CMS action starts by choosing an event.
  router.get('/', (_req: Request, res: Response) => renderList(res));
  router.get('/events', (_req: Request, res: Response) => renderList(res));

  // Before '/events/:id', or 'new' would be read as an event id.
  router.get('/events/new', (_req: Request, res: Response, next: NextFunction) => void (async () => {
    let etsEvents: EtsEvent[] | null = null;
    try {
      etsEvents = opts.etsEvents ? await opts.etsEvents.list() : [];
    } catch {
      log.warn('ets event list unreadable: is VIEW photobooth.ets_events (docs/migrations/08-ets-events.sql) in place?');
    }
    const addedCodes = store.listEvents().flatMap((e) => (e.etsEventCode ? [e.etsEventCode] : []));
    res.type('html').send(renderCmsEventCreatePage({ etsEvents, addedCodes }));
  })().catch(next));

  router.get('/events/:id', (req: Request, res: Response) => {
    const event = store.getEventConfig(req.params.id);
    const summary = store.listEvents().find((candidate) => candidate.id === req.params.id);
    if (!event || !summary) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }
    const notice =
      req.query.saved !== undefined ? 'saved' : req.query.error !== undefined ? 'error' : undefined;
    res.type('html').send(renderCmsEventFormPage({ event, summary, notice }));
  });

  /** An event is added by picking its ets_web event: created, named after it and linked in one step. */
  router.post('/api/events', (req: Request, res: Response, next: NextFunction) => void (async () => {
    const raw = (req.body ?? {}) as { name?: unknown; etsEventCode?: unknown };
    if (!opts.etsEvents) {
      // Test seam: unit suites without an ets catalog still create an unlinked event by name.
      const name = nameField(raw.name);
      if (typeof name !== 'string') {
        res.status(400).json({ error: SAVE_ERROR });
        return;
      }
      const created = store.createEvent({ name });
      log.info(`Created event ${created.id} ("${created.name}")`);
      res.status(201).json(created);
      return;
    }
    const code = typeof raw.etsEventCode === 'string' ? raw.etsEventCode.trim() : '';
    if (!code || code.length > ETS_CODE_MAX) {
      res.status(400).json({ error: SAVE_ERROR });
      return;
    }
    let ets: EtsEvent | undefined;
    try {
      ets = (await opts.etsEvents.list()).find((candidate) => candidate.eventCode === code);
    } catch {
      res.status(503).json({ error: ETS_LIST_UNAVAILABLE });
      return;
    }
    if (!ets) {
      res.status(422).json({ error: ETS_CODE_UNKNOWN });
      return;
    }
    if (store.listEvents().some((e) => e.etsEventCode === code)) {
      res.status(409).json({ error: ETS_CODE_TAKEN });
      return;
    }
    const name = nameField((ets.name || code).slice(0, FIELD_CAPS.name));
    const created = store.createEvent({ name: typeof name === 'string' ? name : code });
    try {
      store.linkEventToEts(created.id, code);
    } catch (err) {
      store.deleteEvent(created.id);
      throw err;
    }
    // Template string, never an object — the winston masking formatters only
    // run mask() on strings. Event names are operator-authored, but they are
    // free text and may carry a guest's or a couple's name, so they take the
    // same masked path every guest-data line in this service takes.
    log.info(`Created event ${created.id} ("${created.name}") from ets event ${code}`);
    res.status(201).json({ ...created, etsEventCode: code });
  })().catch(next));

  /**
   * D-15's upload endpoint. Everything that makes it safe lives in
   * `handleAssetUpload` — this line's only job is to mount it inside the
   * session-gated half of the router, which is what makes the upload
   * authenticated (T-08-16).
   */
  router.post('/api/assets', handleAssetUpload({ uploadDir, maxBytes }));

  /**
   * The event save. Applies one validated patch, or refuses the whole thing —
   * see validateEventPatch() for why a partial write is worse than an error.
   */
  router.post('/api/events/:id', (req: Request, res: Response) => {
    const id = req.params.id;
    if (!store.getEventConfig(id)) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }

    const result = validateEventPatch((req.body ?? {}) as Record<string, unknown>);
    if (!result.ok) {
      res.status(400).json({ error: SAVE_ERROR });
      return;
    }

    if (Object.keys(result.patch).length > 0) store.updateEvent(id, result.patch);
    log.info(`Saved configuration for event ${id}`);
    res.status(200).json({ id, saved: true });
  });

  // Open/close confirmations: the copy says what the operator is about to change.
  for (const action of ['open', 'close'] as const) {
    router.get(`/events/:id/${action}`, (req: Request, res: Response) => {
      const event = store.listEvents().find((candidate) => candidate.id === req.params.id);
      if (!event) {
        res.status(404).json({ error: 'Event not found' });
        return;
      }
      res.type('html').send(renderCmsOpenCloseConfirmPage({ event, action }));
    });

    router.post(`/api/events/:id/${action}`, (req: Request, res: Response) => {
      const id = req.params.id;
      if (!store.getEventConfig(id)) {
        res.status(404).json({ error: 'Event not found' });
        return;
      }
      // Carried in the request, not a dialog: a restored tab or bookmark must not open intake silently.
      if (((req.body ?? {}) as { confirmed?: unknown }).confirmed !== true) {
        res.status(409).json({ error: 'Confirmation required' });
        return;
      }
      if (action === 'open' && !store.listEvents().find((e) => e.id === id)?.etsEventCode) {
        res.status(409).json({ error: NO_ETS_CODE });
        return;
      }
      if (action === 'open') store.openEvent(id);
      else store.closeEvent(id);
      runtime.refresh();
      log.info(`${action === 'open' ? 'Opened' : 'Closed'} event ${id}`);
      res.status(200).json({ id, isOpen: action === 'open' });
    });
  }

  router.get('/events/:id/reject-waiting', (req: Request, res: Response) => {
    const event = store.listEvents().find((candidate) => candidate.id === req.params.id);
    if (!event) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }
    res.type('html').send(renderCmsRejectWaitingConfirmPage({ event }));
  });

  router.post('/api/events/:id/reject-waiting', (req: Request, res: Response) => {
    const id = req.params.id;
    if (!store.getEventConfig(id)) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }
    if (((req.body ?? {}) as { confirmed?: unknown }).confirmed !== true) {
      res.status(409).json({ error: 'Confirmation required' });
      return;
    }
    const rejected = store.rejectQueuedJobs(id);
    log.info(`Rejected ${rejected} waiting guest(s) of event ${id}`);
    res.status(200).json({ rejected });
  });

  /** Link (or unlink with an empty value) the ets_web event code whose guests this event takes. */
  router.post('/api/events/:id/ets-code', (req: Request, res: Response, next: NextFunction) => void (async () => {
    const id = req.params.id;
    if (!store.getEventConfig(id)) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }
    const raw = ((req.body ?? {}) as { etsEventCode?: unknown }).etsEventCode;
    if (raw !== null && (typeof raw !== 'string' || raw.trim().length > ETS_CODE_MAX)) {
      res.status(400).json({ error: SAVE_ERROR });
      return;
    }
    if (raw?.trim() && opts.etsEvents) {
      let known: EtsEvent[];
      try {
        known = await opts.etsEvents.list();
      } catch {
        res.status(503).json({ error: ETS_LIST_UNAVAILABLE });
        return;
      }
      if (!known.some((candidate) => candidate.eventCode === raw.trim())) {
        res.status(422).json({ error: ETS_CODE_UNKNOWN });
        return;
      }
    }
    try {
      store.linkEventToEts(id, raw);
    } catch (err) {
      if (err instanceof Error && err.message === 'ets_event_code already linked') {
        res.status(409).json({ error: ETS_CODE_TAKEN });
        return;
      }
      throw err;
    }
    runtime.refresh();
    log.info(`Linked event ${id} to ets event code ${raw?.trim() || '(none)'}`);
    res.status(200).json({ id, etsEventCode: raw?.trim() || null });
  })().catch(next));

  router.get('/events/:id/delete', (req: Request, res: Response) => {
    const event = store.listEvents().find((candidate) => candidate.id === req.params.id);
    if (!event) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }
    res.type('html').send(
      renderCmsDeleteConfirmPage({
        event,
        photoCount: store.countEventPhotos(event.id),
      }),
    );
  });

  /**
   * D-11's one deletion path, behind the UI-SPEC's typed confirmation.
   *
   * The operator retypes the event's name, exactly, and the SERVER compares
   * it. Typing the name rather than clicking "yes" is what makes deleting the
   * wrong event require a mistake about the name rather than a mis-click, and
   * checking it here rather than in the page is what makes it a control.
   */
  router.post('/api/events/:id/delete', (req: Request, res: Response) => {
    const id = req.params.id;
    const event = store.listEvents().find((candidate) => candidate.id === id);
    if (!event) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }

    const typed = ((req.body ?? {}) as { confirmName?: unknown }).confirmName;
    if (typeof typed !== 'string' || typed.trim() !== event.name) {
      res.status(400).json({ error: 'Confirmation does not match' });
      return;
    }

    // Deleting an event in use would leave its booth pointing nowhere and its
    // waiting guests in a queue nothing serves.
    const inUse = store.eventInUse(id);
    if (inUse) {
      res.status(409).json({ error: EVENT_IN_USE[inUse] });
      return;
    }

    // Read BEFORE the delete: `deleteEvent` is one SQL transaction that removes
    // the photo rows and returns only a count (PHO-03 / H7).
    const jobIds = store.listEventPhotoJobIds(id);
    const result = store.deleteEvent(id);
    // The bytes go AFTER `deleteEvent` has returned, i.e. after its transaction
    // committed — never inside it, where an `unlink` has no rollback. Keyed on
    // the ROWS having gone (`photosDeleted`), not on the event row: the photo
    // rows are removed first inside that transaction, and bytes whose rows are
    // gone are orphans, while bytes whose rows survived must stay.
    const files = result.photosDeleted > 0
      ? removeAssetFiles(jobIds, (jobId) => photoAssets.deleteFor(jobId))
      : { removed: 0, failed: 0 };
    log.info(
      `Deleted event ${id} and ${result.photosDeleted} photo history rows` +
        ` (files removed: ${files.removed}, not removed: ${files.failed})`,
    );
    if (files.failed > 0) {
      log.warn(
        `Photo bytes NOT removed for ${files.failed} job(s) of deleted event ${id} — the rows are deleted but files may remain in the photo directory`,
      );
    }
    res.status(200).json({ deleted: result.deleted, photosDeleted: result.photosDeleted });
  });

  return router;
}
