import { describe, it, expect } from 'vitest';
import { renderCmsActivateConfirmPage } from '../src/cms/cmsEventPages';

// The dispatch gate holds guests received before a DIFFERENT event was
// activated, so the confirmation must not promise they will still be shot.
const event = { id: 'evt-b', name: 'Sự kiện B', createdAt: 0, updatedAt: 0 };

describe('activate-event confirmation copy matches the dispatch gate', () => {
  it('switching to another event warns that waiting guests will be held, not served', () => {
    const html = renderCmsActivateConfirmPage({ event, queueLength: 3, alreadyActive: false });
    expect(html).not.toContain('vẫn được chụp bình thường');
    expect(html).toContain('sẽ không được gọi lên booth');
  });

  it('re-activating the running event keeps the promise that waiting guests are served', () => {
    const html = renderCmsActivateConfirmPage({ event, queueLength: 3, alreadyActive: true });
    expect(html).toContain('vẫn được chụp bình thường');
  });
});
