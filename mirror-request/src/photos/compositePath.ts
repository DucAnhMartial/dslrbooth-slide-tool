// Audit 2026-11-29 K8: dslrBooth composite-path parsing, moved out of
// QueueService unchanged so the photo-attribution rule is testable alone.

/**
 * D11-07 (phase 11): the ONE place "which param is the composite" is
 * decided — called from QueueService.onPrintComposite(), onFileUpload() and
 * agentEventDetail()'s log line, replacing today's independent
 * `str('param5')`/`str('param1')` reads (the duplication that let the
 * param5 hardcode drift unnoticed onto every layout that isn't the 4-shot
 * one it was measured against).
 *
 * `printing` stays `param1` (unchanged, D11-07). `processing_start` scans
 * every `paramN` key in ascending numeric order and keeps the LAST value
 * whose text names a `\Prints\` path — 07-EVIDENCE conclusion 12: the
 * vendor's own docs list originals first, composite last, and the
 * composite's position is layout-dependent (param5 on the 4-shot layout,
 * param2 on the 1-shot layout measured in §C/§D). If no param matches
 * `\Prints\`, falls back to the highest-indexed non-empty param — never a
 * hardcoded index.
 */
export function extractCompositePath(eventType: string, payload: Record<string, unknown>): string {
  const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

  if (eventType === 'printing') {
    return str(payload.param1) ?? '';
  }

  const paramEntries: Array<{ index: number; value: string }> = [];
  for (const key of Object.keys(payload)) {
    const match = /^param(\d+)$/.exec(key);
    if (!match) continue;
    const value = str(payload[key]);
    if (value === undefined) continue;
    paramEntries.push({ index: Number(match[1]), value });
  }
  paramEntries.sort((a, b) => a.index - b.index);

  let lastPrintsMatch: string | undefined;
  for (const entry of paramEntries) {
    if (/\\Prints\\/i.test(entry.value)) lastPrintsMatch = entry.value;
  }
  if (lastPrintsMatch !== undefined) return lastPrintsMatch;

  return paramEntries.length > 0 ? paramEntries[paramEntries.length - 1].value : '';
}

/**
 * D11-03 (phase 11), 07-EVIDENCE conclusion 15: `processing_start` and
 * `printing` were measured to carry the SAME timestamp stem with different
 * copy-count suffixes (`..._1x.jpg` vs `..._2x.jpg`) for one composite on
 * the 4-shot layout. A raw string comparison would make a legitimate
 * approval silently fail D11-03's guard, so every composite comparison in
 * this service goes through this stem, never the raw path: the filename
 * (Windows-or-POSIX separator, either survives a WS relay), with its
 * extension and any trailing `_Nx` copy suffix stripped.
 */
export function compositeStem(compositePath: string): string {
  const normalized = compositePath.replace(/\\/g, '/').trim();
  const base = normalized.split('/').pop() ?? normalized;
  const withoutExtension = base.replace(/\.[^./]+$/, '');
  return withoutExtension.replace(/_\d+x$/i, '');
}
