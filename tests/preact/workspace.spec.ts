import { expect, test } from '@playwright/test';

const undertaking = {
  id: 'work-1', organizationId: 'org-1', organizationName: 'Wanjiku Studio', organizationStanding: 'unverified',
  title: 'Repair the community press', scope: 'Restore the press and document the repair.', status: 'open', createdAt: '2026-11-26T10:00:00.000Z',
  interestCount: 1, reportCount: 0,
};
const organization = { id: 'org-1', name: 'Wanjiku Studio', standing: 'unverified', role: 'manager' };
const network = {
  organizations: [organization],
  members: [{ id: 'person-2', name: 'Amina Builder', organizationId: 'org-1', organizationName: organization.name, role: 'member' }],
};
const gate = (allowed: boolean, reason: string | null = null) => ({ allowed, reason });
const detail = {
  ...undertaking, maturity: 'prototype', evidenceRequired: 0, createdByPersonId: 'person-1', createdByName: 'Wanjiku',
  position: { role: null, isMember: false, isParticipant: false, hasInterest: false, pendingOffer: null, canReview: false },
  actions: {
    canPostWork: gate(false, 'Requires a managing organization role'),
    canTriageInterests: gate(false, 'Requires a managing organization role'),
    canIssueOffer: gate(false, 'Requires a managing organization role'),
    canClose: gate(false, 'Requires a managing organization role'),
    canRegisterInterest: gate(true),
    canAcceptPendingOffer: gate(false, 'No pending offer'),
    canReport: gate(false, 'Participants only'),
    canReflect: gate(false, 'Participants only'),
  },
  myReflection: null, reflections: [], interests: [], offers: [], participants: [], reports: [], events: [],
};
const workbench = {
  person: { id: 'person-1', name: 'Wanjiku' }, organizations: [organization],
  counts: { needsYou: 1, offersToYou: 0, myWork: 0, myInterests: 0 },
  needsYou: [{ kind: 'interest', interestId: 'interest-1', undertakingId: 'work-1', title: undertaking.title, organizationName: organization.name, personName: 'Amina Builder', message: 'I can help with the press restoration.', createdAt: '2026-11-27T10:00:00.000Z' }],
  offersToYou: [], myWork: [], myInterests: [], organizationWork: [],
};
const studioUndertakingId = '123e4567-e89b-42d3-a456-426614174000';
const studioOverview = {
  person: { id: 'person-1' }, counts: {}, organizations: [organization], serverTime: '2026-11-26T10:00:00.000Z',
  types: ['organization', 'undertaking', 'person', 'interest', 'offer', 'report', 'review', 'event'].map((id) => ({
    id, label: id, plural: `${id}s`, description: '', hrefTemplate: null, properties: [], filterable: [],
  })),
};
test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/get-session', (route) => route.fulfill({ json: {
    session: { id: 'session-1', userId: 'person-1' }, user: { id: 'person-1', name: 'Wanjiku account', email: 'person@example.test' },
  } }));
  await page.route('**/api/me/network', (route) => route.fulfill({ json: { data: network } }));
  await page.route('**/api/me/organizations', (route) => route.fulfill({ json: { data: [organization] } }));
  await page.route('**/api/undertakings**', (route) => route.fulfill({ json: { data: [undertaking] } }));
  await page.route('**/api/records', (route) => route.fulfill({ json: { data: { undertakings: [undertaking], events: [] } } }));
  await page.route('**/api/workbench', (route) => route.fulfill({ json: { data: workbench } }));
  await page.route('**/api/undertakings/work-1', (route) => route.fulfill({ json: { data: detail } }));
  await page.route('**/api/studio', (route) => route.fulfill({ json: { data: studioOverview } }));
  await page.route('**/api/studio/query', (route) => route.fulfill({ json: { data: {
    type: 'undertaking', total: 1, facets: [], objects: [{
      type: 'undertaking', id: studioUndertakingId, title: undertaking.title, subtitle: undertaking.organizationName,
      status: 'open', href: '/workspace/workbench/work-1', properties: { title: undertaking.title },
    }],
  } } }));
  await page.route('**/api/studio/graph**', (route) => route.fulfill({ json: { data: {
    root: `undertaking:${studioUndertakingId}`, nodes: [], edges: [],
  } } }));
});

test('root redirects to the public landing route', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/landing$/);
  await expect(page.getByRole('heading', { name: 'One record for people, work, evidence.' })).toBeVisible();
});

test('legacy value routes preserve the explicit empty value view', async ({ page }) => {
  await page.goto('/workspace/value');
  await expect(page).toHaveURL(/\/workspace\/workbench\/value$/);
  await expect(page.getByRole('heading', { name: 'Value', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No value records visible' })).toBeVisible();
  await expect(page.getByText('Work status does not establish settlement.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'No value records visible' })).toBeVisible();
});

test('legacy workspace paths resolve to their canonical destinations', async ({ page }) => {
  const aliases: Array<[string, RegExp]> = [
    ['/workspace/reference', /\/workspace\/studio$/],
    ['/workspace/ontology', /\/workspace\/studio$/],
    ['/workspace/sovereignty', /\/workspace\/studio$/],
    ['/workspace/value', /\/workspace\/workbench\/value$/],
    ['/workspace/intelligence', /\/workspace\/records\/annals$/],
    ['/workspace/network', /\/workspace\/network\/people$/],
    ['/workspace/records', /\/workspace\/records\/canon$/],
  ];
  for (const [alias, canonical] of aliases) {
    await page.goto(alias);
    await expect(page).toHaveURL(canonical);
  }
  await page.goto('/workspace/workbench/value');
  await expect(page.getByRole('heading', { name: 'No value records visible' })).toBeVisible();
});

test('unknown workspace subsections remain not found', async ({ page }) => {
  for (const route of ['/workspace/network/unknown', '/workspace/records/unknown']) {
    await page.goto(route);
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  }
});

test('unauthenticated deep links preserve path and query for sign-in return', async ({ page }) => {
  await page.unroute('**/api/auth/get-session');
  await page.route('**/api/auth/get-session', (route) => route.fulfill({ json: null }));
  await page.goto('/workspace/commons?q=press');
  await expect(page).toHaveURL(/\/sign-in\?redirect=%2Fworkspace%2Fcommons%3Fq%3Dpress$/);
  await expect(page.getByRole('heading', { name: 'Sign in', level: 1 })).toBeVisible();
});

test('workspace destinations render authorized live-data shapes', async ({ page }) => {
  test.setTimeout(120_000);
  const checks: Array<[string, RegExp]> = [
    ['/workspace', /Your desk/],
    ['/workspace/commons', /Open work/],
    ['/workspace/workbench', /Workbench/],
    ['/workspace/network/people', /Network/],
    ['/workspace/network/institutions', /Network/],
    ['/workspace/network/capabilities', /Network/],
    ['/workspace/records/canon', /Records/],
    ['/workspace/records/annals', /Records/],
    ['/workspace/records/roll', /Records/],
    ['/workspace/workbench/work-1', /Repair the community press/],
    ['/workspace/workbench/value', /Value/],
    ['/workspace/studio', /Record explorer/],
    ['/workspace/connect', /Connect/],
    ['/workspace/profile', /Wanjiku/],
    ['/workspace/settings', /Personal settings/],
  ];
  for (const [route, heading] of checks) {
    await page.goto(route);
    await expect(page.getByRole('heading', { level: 1 }).first()).toContainText(heading);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 }).first()).toContainText(heading);
    if (route === '/workspace/commons') {
      await expect(page.getByRole('button', { name: /Repair the community press/ })).toBeVisible();
    }
  }
});

test('environment shell keeps five Operate destinations and follows Studio and Connect routes', async ({ page }) => {
  await page.goto('/workspace');
  await expect(page.getByRole('navigation', { name: 'Operating environments' }).getByRole('button', { name: 'Operate' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('navigation', { name: 'Workspace destinations' }).getByRole('link')).toHaveCount(5);
  await expect(page.getByRole('link', { name: 'My desk' })).toBeVisible();
  await page.goto('/workspace/studio');
  await expect(page.getByRole('navigation', { name: 'Operating environments' }).getByRole('button', { name: 'Studio' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Record explorer' })).toBeVisible();
  await page.goto('/workspace/reference');
  await expect(page).toHaveURL(/\/workspace\/studio$/);
  await page.goto('/workspace/connect');
  await expect(page.getByRole('navigation', { name: 'Operating environments' }).getByRole('button', { name: 'Connect' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Connect', level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Planned Connect capabilities' }).getByText('Partner portals', { exact: true })).toBeVisible();
});

test('workspace routes stay within viewport at supported widths', async ({ page }) => {
  test.setTimeout(120_000);
  const routes = [
    '/workspace', '/workspace/commons', '/workspace/workbench', '/workspace/workbench/work-1',
    '/workspace/workbench/value', '/workspace/network/people', '/workspace/network/institutions',
    '/workspace/network/capabilities', '/workspace/records/canon', '/workspace/records/annals',
    '/workspace/records/roll', '/workspace/studio', '/workspace/connect',
    '/workspace/profile', '/workspace/settings',
  ];
  for (const width of [390, 760, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of routes) {
      await page.goto(route);
      await expect(page.locator('#workspace-main')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${route} at ${width}px`).toBeLessThanOrEqual(width);
    }
  }
});

test('profile changes to a single-column reading flow before the shell gets narrow', async ({ page }) => {
  await page.goto('/workspace/profile');
  const layout = page.locator('.profile-layout');
  for (const width of [875, 1000, 1001, 1100, 1101, 1200]) {
    await page.setViewportSize({ width, height: 844 });
    const columns = await layout.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length);
    expect(columns, `profile columns at ${width}px`).toBe(width <= 1100 ? 1 : 2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `profile overflow at ${width}px`).toBeLessThanOrEqual(width);
  }
});

test('workspace skip link receives keyboard focus', async ({ page }) => {
  await page.goto('/workspace');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
});

test('top bar keeps APT identity, Commons-scoped search, and environment context', async ({ page }) => {
  await page.goto('/workspace');
  await expect(page.getByRole('link', { name: 'APT-LABS home' })).toBeVisible();
  await expect(page.locator('.topbar-identity')).toContainText(/operate/i);
  await expect(page.locator('.topbar-identity')).toContainText('My desk');
  await expect(page.getByRole('searchbox', { name: 'Search open work in Commons' })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search open work in Commons' }).fill('community press');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/workspace\/commons\?q=community%20press$/);
  await page.goto('/workspace/studio');
  await expect(page.locator('.topbar-identity')).toContainText(/studio/i);
  await expect(page.locator('.topbar-identity')).toContainText('Object explorer');
  const account = page.locator('.account-menu');
  await account.locator('summary').click();
  await expect(account.getByRole('link', { name: 'Profile' })).toBeVisible();
  await expect(account.getByRole('link', { name: 'Personal settings' })).toBeVisible();
  await expect(account.getByRole('link', { name: 'Memberships' })).toBeVisible();
  await expect(account.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(account).not.toHaveAttribute('open', '');
  await page.goto('/workspace');
  for (const width of [320, 359, 360, 390, 430, 431, 520, 521, 760, 761, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.getByRole('searchbox', { name: 'Search open work in Commons' })).toBeVisible();
    await expect(page.getByText('Commons', { exact: true }).first()).toBeVisible();
    await expect(account.locator('summary')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `top bar at ${width}px`).toBeLessThanOrEqual(width);
    if (width <= 760) {
      const nav = page.getByRole('navigation', { name: 'Workspace destinations' });
      await expect(nav.getByRole('link')).toHaveCount(5);
      for (const label of ['My desk', 'Commons', 'Workbench', 'Network', 'Records']) await expect(nav.getByRole('link', { name: label })).toBeInViewport();
    }
  }
});

test('mobile environment shell has no horizontal overflow and keeps navigation reachable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/workspace/network/people');
  await expect(page.getByRole('navigation', { name: 'Workspace destinations' }).getByRole('link')).toHaveCount(5);
  await expect(page.getByRole('navigation', { name: 'Operating environments' }).getByRole('button')).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('link', { name: 'Workbench' }).click();
  await expect(page).toHaveURL(/\/workspace\/workbench$/);
  await expect(page.getByRole('heading', { name: 'Workbench', level: 1 })).toBeVisible();
});

test('theme toggle switches and persists the chosen theme', async ({ page }) => {
  await page.goto('/workspace');
  const toggle = page.getByRole('button', { name: 'Switch to light theme' });
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('command palette opens on Ctrl+K and navigates to Studio', async ({ page }) => {
  await page.goto('/workspace');
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog', { name: 'Go to' })).toBeVisible();
  await page.getByPlaceholder('Search environments and destinations').fill('Studio');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/workspace\/studio$/);
  await page.keyboard.press('g');
  await page.keyboard.press('w');
  await expect(page).toHaveURL(/\/workspace\/workbench$/);
});

test('Studio type and search filters survive direct links, refresh, and navigation', async ({ page }) => {
  await page.goto('/workspace/studio?type=person&q=Amina');
  await expect(page.getByRole('tab', { name: /persons/i })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Search persons')).toHaveValue('Amina');
  await page.reload();
  await expect(page.getByRole('tab', { name: /persons/i })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Search persons')).toHaveValue('Amina');
  await page.getByRole('tab', { name: /organizations/i }).click();
  await expect(page).toHaveURL(/\/workspace\/studio\?type=organization&q=Amina$/);
});

test('Studio trims submitted search without issuing duplicate queries', async ({ page }) => {
  const searches: string[] = [];
  await page.route('**/api/studio/query', async (route) => {
    searches.push(route.request().postDataJSON().search ?? '');
    await route.fulfill({ json: { data: { type: 'undertaking', total: 0, facets: [], objects: [] } } });
  });
  await page.goto('/workspace/studio');
  await expect.poll(() => searches.length).toBe(1);
  searches.length = 0;
  const search = page.getByLabel('Search undertakings');
  await search.fill('Amina ');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page).toHaveURL(/\/workspace\/studio\?q=Amina$/);
  await expect(search).toHaveValue('Amina');
  await expect.poll(() => searches.length).toBe(1);
  expect(searches).toEqual(['Amina']);
});

test('Studio records have one keyboard-accessible selection control', async ({ page }) => {
  let graphRequests = 0;
  await page.route('**/api/studio/graph**', async (route) => {
    graphRequests += 1;
    await route.fulfill({ json: { data: { root: `undertaking:${studioUndertakingId}`, nodes: [], edges: [] } } });
  });
  await page.goto('/workspace/studio');
  const record = page.getByRole('button', { name: 'Repair the community press' });
  await expect(record).toBeVisible();
  await record.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Repair the community press' })).toBeVisible();
  await expect.poll(() => graphRequests).toBe(1);
});

test('graph mode lists and selects authorized records accessibly', async ({ page }) => {
  await page.goto('/workspace/network/people');
  await page.getByRole('button', { name: 'Graph' }).click();
  await expect(page.getByRole('heading', { name: 'Visible nodes' })).toBeVisible();
  const workNode = page.getByRole('button', { name: /Repair the community press Undertaking/ });
  await workNode.click();
  await expect(page.getByRole('heading', { name: 'Repair the community press' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open in Workbench →' })).toBeVisible();
});

test('home desk filters the authorized register and inspects selected context', async ({ page }) => {
  await page.goto('/workspace');
  await expect(page.getByRole('heading', { name: 'Needs your attention' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Review interest Repair the community press/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Repair the community press' })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Selected undertaking' }).getByText('Restore the press and document the repair.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open record' })).toHaveAttribute('href', '/workspace/workbench/work-1');
  await page.screenshot({ path: 'C:/Users/zION/AppData/Local/Temp/aptlabs-home-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'C:/Users/zION/AppData/Local/Temp/aptlabs-home-mobile.png', fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.getByLabel('Find a record').fill('no matching record');
  await expect(page.getByRole('heading', { name: 'No work matches these filters' })).toBeVisible();
  await page.getByLabel('Find a record').clear();
  await page.getByLabel('Status').selectOption('closed');
  await expect(page.getByRole('heading', { name: 'No work matches these filters' })).toBeVisible();
});

test('Roll explains empty authorized lineage stages', async ({ page }) => {
  await page.route('**/api/undertakings/work-1', (route) => route.fulfill({ json: { data: detail } }));
  await page.goto('/workspace/records/roll');
  await page.getByText('Repair the community press', { exact: true }).first().click();
  await expect(page.getByText('No interest recorded.')).toBeVisible();
  await expect(page.getByText('No reports filed.')).toBeVisible();
});

test('closed participants can create an attributed, revisable personal reflection', async ({ page }) => {
  const closedWork = {
    ...detail,
    status: 'closed',
    position: { ...detail.position, isParticipant: true },
    actions: { ...detail.actions, canReport: gate(false, 'Work is closed'), canReflect: gate(true) },
    myReflection: null,
    reflections: [],
  };
  await page.route('**/api/undertakings/work-1', (route) => route.fulfill({ json: { data: closedWork } }));
  await page.goto('/workspace/workbench/work-1');
  await expect(page.getByRole('heading', { name: 'Personal reflection' })).toBeVisible();
  await expect(page.getByLabel('What did you learn?')).toBeVisible();
  await expect(page.getByText('No amounts, account details, or payment instructions.')).toBeVisible();
  await page.getByLabel('What did you learn?').fill('Tested the press alignment before printing.');
  await page.getByLabel('What value did the work create for the local community?').fill('The community can print notices locally.');
  await page.getByLabel('Context', { exact: true }).fill('No separate financial record is indicated.');
  let submitted: unknown;
  await page.route('**/api/undertakings/work-1/reflection', async (route) => {
    submitted = route.request().postDataJSON();
    await route.fulfill({ status: 201, json: { data: { version: 1 } } });
  });
  await page.getByRole('button', { name: 'Record reflection' }).click();
  await expect.poll(() => submitted).toMatchObject({
    learning: 'Tested the press alignment before printing.',
    localValue: 'The community can print notices locally.',
    financialRecordAssessment: 'uncertain',
    expectedVersion: 0,
  });
  await expect(page.getByRole('status')).toContainText('Reflection recorded');
});

test('sign-in validation is client-side and shows a clear error', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Email required.')).toBeVisible();
  await expect(page.getByText('Password required.')).toBeVisible();
});

test('command gates disable actions with terse reasons and block section bodies', async ({ page }) => {
  const closedWork = {
    ...detail,
    status: 'closed',
    position: { ...detail.position, isParticipant: true, role: null },
    actions: { ...detail.actions, canReport: gate(false, 'Work is closed'), canRegisterInterest: gate(false, 'Work is closed to new interest') },
  };
  await page.route('**/api/undertakings/work-1', (route) => route.fulfill({ json: { data: closedWork } }));
  await page.goto('/workspace/workbench/work-1');
  await expect(page.getByText('Work is closed', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit report' })).toHaveCount(0);
});

test('profile separates participation, submitted reports, review, and memberships', async ({ page }) => {
  await page.route('**/api/workbench', (route) => route.fulfill({ json: { data: {
    ...workbench,
    myWork: [{ undertakingId: 'work-1', title: undertaking.title, scope: undertaking.scope, status: 'active', organizationId: 'org-1', organizationName: 'Wanjiku Studio', joinedAt: '2026-11-25T10:00:00.000Z' }],
    myInterests: [{ undertakingId: 'work-2', title: 'Restore the water pump', status: 'open', organizationName: 'North Works', message: 'I can help with testing.', createdAt: '2026-11-26T10:00:00.000Z' }],
  } } }));
  await page.route('**/api/undertakings/work-1', (route) => route.fulfill({ json: { data: {
    ...detail,
    position: { ...detail.position, isParticipant: true },
    reports: [{ id: 'report-1', authorPersonId: 'person-1', authorName: 'Wanjiku', report: 'Repaired the press rollers and tested the feed.', standing: 'unverified', hashAnchor: 'sha256:abc', contradictsReportId: null, createdAt: '2026-11-27T10:00:00.000Z', artifacts: [{ id: 'artifact-1', label: 'Test notes', kind: 'document', summary: 'Feed test results', sha256: 'abcdef1234567890', capturedAt: '2026-11-27T10:00:00.000Z' }], review: { id: 'review-1', reportId: 'report-1', reviewerName: 'Amina', decision: 'accepted', rationale: 'Feed test repeated successfully.', createdAt: '2026-11-28T10:00:00.000Z' } }],
  } } }));
  await page.goto('/workspace/profile');
  await expect(page.getByRole('heading', { name: 'Wanjiku', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sign-in details' })).toBeVisible();
  await expect(page.locator('#workspace-main').getByText('Wanjiku account', { exact: true })).toBeVisible();
  await expect(page.locator('#workspace-main').getByText('person@example.test')).toBeVisible();
  await expect(page.getByText('No accepted work is recorded for this person yet.')).toHaveCount(0);
  const workButton = page.getByRole('button', { name: /Repair the community press/ });
  await expect(workButton).toHaveAttribute('aria-controls', 'profile-work-details');
  await expect(workButton).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByText('Self-submitted report')).toBeVisible();
  await expect(page.getByText('Repaired the press rollers and tested the feed.')).toBeVisible();
  await expect(page.getByText('Organizational review · Accepted')).toBeVisible();
  await expect(page.getByText('Feed test repeated successfully.')).toBeVisible();
  await expect(page.getByRole('link', { name: /Restore the water pump/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Expressions of interest' })).toBeVisible();
  await expect(page.getByText('Wanjiku Studio', { exact: true })).toBeVisible();
});

test('profile shows report read failures instead of implying no submitted reports', async ({ page }) => {
  await page.route('**/api/workbench', (route) => route.fulfill({ json: { data: {
    ...workbench,
    myWork: [{ undertakingId: 'work-1', title: undertaking.title, scope: undertaking.scope, status: 'active', organizationId: 'org-1', organizationName: 'Wanjiku Studio', joinedAt: '2026-11-25T10:00:00.000Z' }],
  } } }));
  await page.route('**/api/undertakings/work-1', (route) => route.fulfill({ status: 503, json: { error: 'service_unavailable' } }));
  await page.goto('/workspace/profile');
  await expect(page.getByRole('heading', { name: 'Reports unavailable' })).toBeVisible();
  await expect(page.getByText('No submitted reports are recorded for this work.')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('account menu groups profile, personal settings, memberships, and sign out', async ({ page }) => {
  await page.goto('/workspace');
  const account = page.locator('.account-menu');
  await account.locator('summary').click();
  await expect(account.getByRole('link', { name: 'Profile' })).toBeVisible();
  await account.getByRole('link', { name: 'Memberships' }).click();
  await expect(page).toHaveURL(/\/workspace\/settings#workspace-memberships$/);
  await expect(page.getByRole('heading', { name: 'Memberships' })).toBeVisible();
});

test('settings persist theme choice and reduced motion', async ({ page }) => {
  await page.goto('/workspace/settings');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await page.getByRole('radio', { name: 'System' }).click();
  await page.getByLabel('Disable transitions').check();
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'off');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'off');
  await page.getByRole('radio', { name: 'Light' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('connect verifier posts a bundle and renders the three dimensions', async ({ page }) => {
  let posted: unknown;
  await page.route('**/api/vc/verify', async (route) => {
    posted = route.request().postDataJSON();
    await route.fulfill({ json: { data: {
      cryptographicIntegrity: true, issuerKnown: false, factualStanding: 'unverified',
      warnings: ['Issuer not in known set'], summary: 'Bundle fails issuer check.',
    } } });
  });
  await page.goto('/workspace/connect');
  await page.getByLabel('Bundle JSON').fill('{"issuer":"did:example:123"}');
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect.poll(() => posted).toMatchObject({ bundle: { issuer: 'did:example:123' } });
  await expect(page.getByText('Integrity')).toBeVisible();
  await expect(page.getByText('Issuer known')).toBeVisible();
  await expect(page.getByText('Standing')).toBeVisible();
  await expect(page.getByText('Issuer not in known set')).toBeVisible();
});

test('connect verifier reports signing_unconfigured without an apology', async ({ page }) => {
  await page.route('**/api/vc/verify', (route) => route.fulfill({ status: 503, json: { error: 'signing_unconfigured' } }));
  await page.goto('/workspace/connect');
  await page.getByLabel('Bundle JSON').fill('{}');
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByText('Signing not configured')).toBeVisible();
});
