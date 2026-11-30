import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// The icon module pulls ~240 Phosphor ESM files, which kills the Vitest worker on
// this host (worker exits before collection completes). This spec asserts copy and
// structure, not iconography, so icons are stubbed out here.
vi.mock('./icons', () => {
  const Icon = () => null;
  // Any name the component imports resolves to a no-op icon; Vitest checks
  // exported names with `in`, so the proxy must claim every key exists.
  return new Proxy(
    {},
    {
      get: (_target, prop) =>
        prop === 'then' || prop === '__esModule' ? undefined : Icon,
      has: () => true,
      getOwnPropertyDescriptor: () => ({
        enumerable: true,
        configurable: true,
        value: Icon,
      }),
    },
  );
});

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
