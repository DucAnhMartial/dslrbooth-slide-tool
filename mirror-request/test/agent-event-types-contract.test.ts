import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { SERVER_HANDLED_EVENT_TYPES } from '../src/agent/agentConfigContract';

// ---------------------------------------------------------------------------
// Plan 18-04 — AGT-11's drift gate.
//
// The service pushes the Agent a list of trigger types worth forwarding
// (`SERVER_HANDLED_EVENT_TYPES`), and the Agent drops everything else before it
// reaches the outbox. That list is only correct while it equals the set of
// `eventType === '<x>'` branches in `QueueService.onAgentEvent`. If a seventh
// branch is added there and the constant is not updated, the Agent silently
// stops forwarding a type the service now handles — customer events lost with
// no error anywhere. This file makes that drift a red test.
//
// A static gate that reads zero keys stays green, and that is exactly the 17-03
// failure mode CONTEXT D-05 exists to prevent (Pitfall A11-2). So the size is
// asserted FIRST, and the extraction is a pure function of a source STRING so
// that the cases below can run it on fake sources and prove the gate is not
// empty and is not poisoned by a comment.
// ---------------------------------------------------------------------------

const QUEUE_SERVICE_PATH = path.join(__dirname, '..', 'src', 'queue', 'queueService.ts');

/**
 * Block and line comments removed. Without this a comment that merely MENTIONS
 * `eventType === 'countdown'` would add `countdown` to the extracted set.
 */
function stripCommentLines(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
}

/**
 * The set of literal strings `eventType` is compared against inside the body of
 * `onAgentEvent`, extracted from a source STRING (never a path, so a test can
 * hand it a fake source). Returns an empty array when there is no such method
 * or no such comparison — it never throws on "found nothing", because the
 * caller's size assertion is the thing that must turn that into a failure.
 */
function extractHandledEventTypes(source: string): string[] {
  const stripped = stripCommentLines(source);
  const match = /\bonAgentEvent\s*\(\s*eventType\s*:\s*string[^)]*\)\s*:\s*void\s*\{/.exec(stripped);
  if (!match) return [];

  // Brace-depth counting from the method's opening `{` to its matching `}`.
  const open = match.index + match[0].length - 1;
  let depth = 0;
  let end = -1;
  for (let i = open; i < stripped.length; i++) {
    const ch = stripped[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) { end = i; break; }
    }
  }
  if (end < 0) return [];

  const body = stripped.slice(open, end + 1);
  const found = new Set<string>();
  for (const m of body.matchAll(/\beventType\s*===\s*(['"])([^'"]+)\1/g)) found.add(m[2]);
  return [...found];
}

/**
 * The gate. ORDER IS LOAD-BEARING: the size is asserted before the sets are
 * compared, so an extraction that read nothing fails here on `0 !== 6` rather
 * than being compared against anything.
 */
function assertNoDrift(extracted: string[]): void {
  // Six, written out as a literal and NOT derived from the constant under
  // test: a size derived from it would let an extraction that read nothing
  // agree with a constant that had also been emptied.
  expect(extracted.length).toBe(6);
  expect([...extracted].sort()).toEqual([...SERVER_HANDLED_EVENT_TYPES].sort());
}

/** A minimal stand-in for `queueService.ts` with the given branch literals. */
function fakeSource(branches: string[], extraLines = ''): string {
  const chain = branches
    .map((type, index) => `${index === 0 ? '' : ' else '}if (eventType === '${type}') { this.noop(); }`)
    .join('');
  return [
    'class QueueService {',
    "  onAgentEvent(eventType: string, jobId?: string, payload?: Record<string, unknown>, meta?: { timestamp?: number }): void {",
    extraLines,
    `    ${chain}`,
    '  }',
    '  other(): void { return; }',
    '}',
  ].join('\n');
}

describe('AGT-11 drift gate — the pushed trigger list equals the branches of onAgentEvent', () => {
  it('Test 17: the real onAgentEvent has exactly six eventType branches and they equal SERVER_HANDLED_EVENT_TYPES', () => {
    const extracted = extractHandledEventTypes(fs.readFileSync(QUEUE_SERVICE_PATH, 'utf8'));

    // Size FIRST, on its own line, so a failure names which half failed.
    expect(extracted.length).toBe(6);
    assertNoDrift(extracted);
    // Two constants spelled in two orders are still equal: order is not load-bearing.
    expect([...extracted].sort()).toEqual([...SERVER_HANDLED_EVENT_TYPES].sort());
  });

  it('Test 18: the gate is not vacuous — an extraction that reads NOTHING fails the size assertion, not the set comparison', () => {
    const extracted = extractHandledEventTypes(fakeSource([]));
    expect(extracted).toEqual([]);

    // The thrown message must be the SIZE one: `expected 0 to be 6` (vitest prints `+0`). If this
    // were to pass for an empty set, the real gate above could stay green while
    // reading no keys at all.
    expect(() => assertNoDrift(extracted)).toThrow(/expected \+?0 to be 6/);

    // And the same for source with no onAgentEvent method at all.
    expect(extractHandledEventTypes('class Nothing {}')).toEqual([]);
    expect(() => assertNoDrift(extractHandledEventTypes('class Nothing {}'))).toThrow(/expected \+?0 to be 6/);
  });

  it('Test 19: a comment that mentions an unhandled type does not poison the extracted set', () => {
    // The fake carries the same branches as the constant and, in COMMENTS, two
    // made-up types. Made-up on purpose: this case tests the comment filter, so
    // it must not share a name with any real type and so cannot be moved by a
    // change to the constant.
    const poisoned = fakeSource(
      [...SERVER_HANDLED_EVENT_TYPES],
      [
        "    // an old note: eventType === 'zz_commented_line' used to be handled here",
        "    /* eventType === 'zz_commented_block' */",
      ].join('\n'),
    );

    const extracted = extractHandledEventTypes(poisoned);

    expect(extracted).not.toContain('zz_commented_line');
    expect(extracted).not.toContain('zz_commented_block');
    expect(() => assertNoDrift(extracted)).not.toThrow();

    // Control: the same two names as REAL code do add to the set, so the
    // comment filter above is what kept them out and not a blind extractor.
    const real = fakeSource(['zz_commented_line', 'zz_commented_block']);
    expect(extractHandledEventTypes(real).sort()).toEqual(['zz_commented_block', 'zz_commented_line']);
  });

  it('a seventh branch fails the SIZE assertion (7 !== 6), which is how a new handler is forced to update the constant', () => {
    const seven = fakeSource([...SERVER_HANDLED_EVENT_TYPES, 'zz_extra_type']);
    const extracted = extractHandledEventTypes(seven);

    expect(extracted).toHaveLength(7);
    expect(() => assertNoDrift(extracted)).toThrow(/expected 7 to be 6/);
  });

  it('six branches with one DIFFERENT type fails the SET comparison — equal size is not enough', () => {
    const swapped = fakeSource([...SERVER_HANDLED_EVENT_TYPES.slice(0, 5), 'zz_swapped_type']);
    const extracted = extractHandledEventTypes(swapped);

    expect(extracted).toHaveLength(6);
    expect(() => assertNoDrift(extracted)).toThrow(/deeply equal/);
  });
});
