import { describe, expect, it } from 'vitest';
import { compositeStem, extractCompositePath } from '../src/photos/compositePath';

// K8 (audit 2026-11-29): the composite rules the photo-attribution guards
// depend on, pinned without a QueueService.

describe('compositePath', () => {
  it('processing_start keeps the LAST \\Prints\\ param, whatever its index', () => {
    expect(extractCompositePath('processing_start', {
      param1: 'C:\\b\\Singles\\1.jpg', param2: 'C:\\b\\Prints\\x.jpg', param3: 'C:\\b\\Prints\\y.jpg', param4: 'Event',
    })).toBe('C:\\b\\Prints\\y.jpg');
  });

  it('falls back to the highest-indexed non-empty param; printing is always param1', () => {
    expect(extractCompositePath('processing_start', { param1: 'a', param10: 'b', param2: ' ' })).toBe('b');
    expect(extractCompositePath('printing', { param1: ' C:\\b\\Prints\\p.jpg ', param2: 'x' })).toBe('C:\\b\\Prints\\p.jpg');
  });

  it('the stem drops directory, extension and copy-count suffix, on either separator', () => {
    expect(compositeStem('C:\\b\\Prints\\20261129_100000_000_2x.jpg')).toBe('20261129_100000_000');
    expect(compositeStem('/b/Prints/20261129_100000_000.jpg')).toBe('20261129_100000_000');
  });
});
