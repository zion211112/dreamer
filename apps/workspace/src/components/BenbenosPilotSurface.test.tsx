import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { BenbenosPilotSurface } from './BenbenosPilotSurface';

describe('BenbenosPilotSurface', () => {
  it('presents the Commons pilot target as planned scope, not claimable work', () => {
    const html = renderToStaticMarkup(
      <BenbenosPilotSurface mode="commons" onOpenWorkbench={vi.fn()} />,
    );

    expect(html).toContain('50');
    expect(html).toContain('PLANNED SCOPE');
    expect(html).toContain('No validated item briefs are published in this workspace.');
    expect(html).toContain('Adults claim in v1');
    expect(html).not.toContain('Claim this item');
  });

  it('shows a clear Workbench waiting state and a route back to Commons', () => {
    const html = renderToStaticMarkup(
      <BenbenosPilotSurface mode="workbench" onOpenCommons={vi.fn()} />,
    );

    expect(html).toContain('NOTHING TO CLAIM');
    expect(html).toContain('Claim, delivery, review and acceptance actions stay disabled until both are ready.');
    expect(html).toContain('Project context');
  });
});
