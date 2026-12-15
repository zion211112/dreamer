import { expect, type Page, test } from '@playwright/test';

// The workspace has no demo door: entry is a real sign-in. These credentials
// belong to the operator account the E2E fixture creates in the throwaway
// database (apps/workspace/server/fixtures/e2e-accounts.ts).
const E2E_EMAIL = 'operator@e2e.aptlabs.local';
const E2E_PASSWORD = 'PilotE2E!2026';

async function enterWorkspace(page: Page) {
  await page.goto('/');
  // A visitor meets the landing first, then the access step, then the workspace.
  await page.locator('.lp .pill-solid').click();
  await page.locator('#au-email').fill(E2E_EMAIL);
  await page.locator('#au-password').fill(E2E_PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('.op-title')).toBeVisible();
}

test.describe('operator workspace', () => {
  test('signs the operator in and lands on today', async ({ page }) => {
    await enterWorkspace(page);
    await expect(page.locator('.op-title')).toHaveText('Today');
    for (const label of ['Today', 'My work', 'Community', 'Records']) {
      await expect(page.locator('.nav-item', { hasText: label }).first()).toBeVisible();
    }
    // The first read after the door pays the cold-start cost of schema + seed.
    await expect(page.locator('.op-stat').first()).toBeVisible({ timeout: 30_000 });
  });

  test('opens the Connect console and reads the registry', async ({ page }) => {
    await enterWorkspace(page);
    // Exact name: Today carries a row whose copy mentions "Connect", and a
    // substring match would resolve to two buttons.
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    // The workspace navigator is the surface switch: one item per view, no
    // second set of tabs, and the registry is the working one.
    await expect(page.locator('.nav-item', { hasText: 'Integrations' }).first()).toBeVisible();
    await expect(page.locator('.nav-item', { hasText: 'API keys' }).first()).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(0);
    // The shell names the view; it explains nothing.
    await expect(page.locator('.cx-mast-title')).toHaveText('Integrations');
    // A source is listed with what it carries and the health of this host's
    // path to it — a name and a logo are never evidence of a working path.
    await expect(page.locator('.cx-registry-table')).toContainText('United Nations SDG API');
    await expect(page.locator('.cx-registry-table')).toContainText('reads in');
    await expect(page.getByRole('button', { name: 'CHECK' })).toBeVisible();

    await page.locator('.nav-item', { hasText: 'API keys' }).first().click();
    await expect(page.locator('.cx-mast-title')).toHaveText('API keys');
    await expect(page.locator('.cx-caption')).toContainText('/api/exchange/v1/');
  });

  test('opens a connection, runs a tool, and keeps the lineage', async ({ page }) => {
    await enterWorkspace(page);

    // An institutional connection needs a body behind it. Founding one is the
    // operator's own write; it goes through the API here because the console
    // is the surface under test, not the founding flow.
    const session = await (await page.request.get('/api/auth/session')).json();
    const org = await (
      await page.request.post('/api/organisations', {
        headers: { 'X-CSRF-Token': session.csrfToken },
        data: { name: 'Kericho Tea Board', kind: 'cooperative' },
      })
    ).json();
    expect(org.organisationId).toBeTruthy();

    await page.getByRole('button', { name: 'Connect', exact: true }).click();

    // The catalog names what can be connected and on what evidence. A provider
    // with no arrangement is `requested`, never green.
    await page.locator('.nav-item', { hasText: 'Catalog' }).first().click();
    await expect(page.locator('.cx-mast-title')).toHaveText('Catalog');
    await expect(page.locator('.cx-registry-table')).toContainText('Kenya Tea Development Agency');
    await expect(page.locator('.cx-registry-table')).toContainText('requested');

    // Open the connection from the console itself.
    await page.locator('.nav-item', { hasText: 'Connections' }).first().click();
    await expect(page.locator('.cx-mast-title')).toHaveText('Connections');
    await expect(page.getByText('no connection in this class')).toBeVisible();
    await page.getByLabel('Provider').selectOption({ label: 'Kenya Tea Development Agency' });
    await page.getByLabel('External account or system').fill('ktda drop share 2026-11');
    await page.getByLabel('Owning organisation').selectOption({ index: 1 });
    await page.getByRole('textbox', { name: 'Scopes' }).fill('read:ktda:batches, read:ktda:laboratory');
    await page.getByLabel('Class ceiling').selectOption('read');
    await page.getByRole('checkbox', { name: 'Agent access' }).check();
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await expect(page.getByText(/Open and live/)).toBeVisible();
    // Connections are grouped by state now, so the new row lives in the
    // Active list rather than a flat registry table.
    await expect(page.getByRole('list', { name: 'Active connections' })).toContainText('ktda drop share 2026-11');

    // The gateway shows only what this caller may use, and runs it here.
    await page.locator('.nav-item', { hasText: 'Tools' }).first().click();
    await expect(page.locator('.cx-mast-title')).toHaveText('Tools');
    const tool = page.locator('.cx-registry-table tbody tr', { hasText: 'ktda.batches.read' });
    await expect(tool).toContainText('runs here');
    await tool.getByRole('button', { name: 'Run' }).click();
    await expect(page.locator('.cx-secret-title')).toContainText('executed');

    // What came in is lineage: a run with its row counts, mappings that cite
    // the source rows, and the arrangement the read happened under.
    await page.locator('.nav-item', { hasText: 'Data' }).first().click();
    await expect(page.locator('.cx-mast-title')).toHaveText('Data');
    await expect(page.locator('.cx-registry-table')).toContainText('Kenya Tea Development Agency');
    await expect(page.locator('.cx-registry-table')).toContainText('6 read');
    // A read that creates no record cites nothing. The mappings table fills
    // when a consequential write attaches citations to the record it made.
    await expect(page.getByText('mappings: none yet')).toBeVisible();
    await expect(page.locator('.cx-mini-table').last()).toContainText('separate lawful basis');
  });

  test('opens an undertaking dossier from my work', async ({ page }) => {
    await enterWorkspace(page);
    await page.locator('.nav-item', { hasText: 'My work' }).first().click();
    await expect(page.locator('.op-title')).toHaveText('My work');
    await page.locator('.op-und').first().click();
    await expect(page.locator('.op-detail-title')).toBeVisible();
    await expect(page.getByRole('tab', { name: /Commitments/ })).toBeVisible();
    await expect(page.locator('.op-facts')).toContainText('Envelope');
  });

  test('keeps the dossier in the address and restores it on reload', async ({ page }) => {
    await enterWorkspace(page);
    await expect(page).toHaveURL(/#\/today$/);
    await page.locator('.nav-item', { hasText: 'My work' }).first().click();
    await expect(page).toHaveURL(/#\/work$/);
    await page.locator('.op-und').first().click();
    await expect(page.locator('.op-detail-title')).toBeVisible();
    await expect(page).toHaveURL(/#\/work\/UND-[A-Z0-9-]+$/);
    const title = await page.locator('.op-detail-title').innerText();
    const dossierUrl = page.url();

    // A reload is a cold start against the same session: the link is the state.
    await page.reload();
    await expect(page.locator('.op-detail-title')).toHaveText(title);
    expect(page.url()).toBe(dossierUrl);

    // Leaving the dossier leaves the address too.
    await page.locator('.op-back').click();
    await expect(page.locator('.op-title')).toHaveText('My work');
    await expect(page).toHaveURL(/#\/work$/);
  });

  test('publishes a lesson into institutional memory', async ({ page }) => {
    await enterWorkspace(page);
    await page.locator('.nav-item', { hasText: 'Community' }).first().click();
    await expect(page.locator('.op-title')).toHaveText('Community');
    await page.getByRole('button', { name: 'Publish a lesson' }).click();
    await expect(page.getByRole('heading', { name: 'Publish to institutional memory' })).toBeVisible();
    const title = `E2E lesson ${Date.now()}`;
    await page.locator('.op-form input.op-input').first().fill(title);
    await page.locator('.op-form textarea.op-input').fill('Published by the workspace smoke test to prove the governed write path settles an entry.');
    await page.getByRole('button', { name: 'Publish as knowledge' }).click();
    await expect(page.locator('.op-flash, [role="status"]').first()).toContainText('published', { timeout: 20_000 });
  });

  test('dispatches a queued outbox event and appends the proof', async ({ page }) => {
    await enterWorkspace(page);
    await page.locator('.nav-item', { hasText: 'Records' }).first().click();
    await page.getByRole('button', { name: 'Outbox' }).click();
    const dispatch = page.getByRole('button', { name: 'Dispatch' }).first();
    await expect(dispatch).toBeVisible({ timeout: 20_000 });
    await dispatch.click();
    await expect(page.getByText('Dispatched. Delivery is appended to the ledger.')).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Ledger' }).click();
    await expect(page.locator('.op-ledger tbody tr').first()).toContainText('connect_dispatch_webhook');
  });

  test('filters the provenance ledger', async ({ page }) => {
    await enterWorkspace(page);
    await page.locator('.nav-item', { hasText: 'Records' }).first().click();
    await expect(page.locator('.op-title')).toHaveText('Records');
    await expect(page.locator('.op-ledger tbody tr').first()).toBeVisible();
    await page.getByLabel('Search records').fill('UND-2026-0418');
    await expect(page.locator('.op-ledger tbody tr').first()).toContainText('UND-2026-0418');
    // A search that finds nothing offers the way back, not just a hint.
    await page.getByLabel('Search records').fill('zzzz-nothing');
    await expect(page.getByText('No entries match.')).toBeVisible();
    await page.locator('.op-empty').getByRole('button', { name: 'Clear search' }).click();
    await expect(page.locator('.op-ledger tbody tr').first()).toBeVisible();
    // The chain's claim is checkable from the surface that makes it.
    await page.getByRole('button', { name: 'Verify chain' }).click();
    await expect(page.locator('.op-chain')).toContainText('Chain intact');
    // The canon can leave the building: the filtered view downloads as CSV.
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^aptlabs-ledger-\d{4}-\d{2}-\d{2}\.csv$/);
  });

  test('clears a records search from the field itself', async ({ page }) => {
    await enterWorkspace(page);
    await page.locator('.nav-item', { hasText: 'Records' }).first().click();
    await expect(page.locator('.op-ledger tbody tr').first()).toBeVisible();
    await page.getByLabel('Search records').fill('zzzz-nothing');
    await expect(page.getByText('No entries match.')).toBeVisible();
    // The field owns a clear affordance in ink, not the browser's blue glyph.
    await page.locator('.op-search-clear').click();
    await expect(page.getByLabel('Search records')).toHaveValue('');
    await expect(page.locator('.op-ledger tbody tr').first()).toBeVisible();
    // Escape returns the register without moving focus out of the field.
    await page.getByLabel('Search records').fill('UND-2026-0418');
    await page.getByLabel('Search records').press('Escape');
    await expect(page.getByLabel('Search records')).toHaveValue('');
    await expect(page.getByLabel('Search records')).toBeFocused();
  });

  test('opens a claim dossier from records and returns to the claims lens', async ({ page }) => {
    await enterWorkspace(page);
    await page.locator('.nav-item', { hasText: 'Records' }).first().click();
    await page.getByRole('button', { name: 'Claims' }).click();
    const open = page.getByRole('button', { name: 'Open dossier' }).first();
    await expect(open).toBeVisible({ timeout: 20_000 });
    await open.click();
    await expect(page.locator('.op-detail-title')).toBeVisible();
    // The dossier remembers the surface it was opened from, not a fixed default.
    await expect(page.locator('.op-back')).toHaveText('Records');
    await page.locator('.op-back').click();
    await expect(page.locator('.op-title')).toHaveText('Records');
    await expect(page.getByRole('button', { name: 'Claims' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('returns to the door when the session ends mid-write', async ({ page, context }) => {
    await enterWorkspace(page);
    await page.locator('.nav-item', { hasText: 'Community' }).first().click();
    await page.getByRole('button', { name: 'Publish a lesson' }).click();
    await page.locator('.op-form input.op-input').first().fill('A lesson the door refused');
    await page.locator('.op-form textarea.op-input').fill('Written after the session cookie was cleared, so the kernel should answer 401.');
    await context.clearCookies();
    await page.getByRole('button', { name: 'Publish as knowledge' }).click();
    // The write is refused by the session, and the shell returns the reader to
    // the published door with the reason rather than a dead error in the form.
    await expect(page.getByText('Your session ended. Sign in again.')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.au-form')).toBeVisible();
  });

  test('moves dossier strata with the arrow keys and keeps focus with them', async ({ page }) => {
    await enterWorkspace(page);
    await page.locator('.op-row').first().click();
    await expect(page.locator('.op-detail-title')).toBeVisible();
    const selected = page.locator('.op-tab[aria-selected="true"]');
    const before = await selected.textContent();
    await selected.focus();
    await page.keyboard.press('ArrowRight');
    const after = page.locator('.op-tab[aria-selected="true"]');
    await expect(after).toBeFocused();
    expect(await after.textContent()).not.toBe(before);
    // Home returns to the first stratum, End to the last.
    await page.keyboard.press('End');
    await expect(page.locator('.op-tab').last()).toBeFocused();
    await page.keyboard.press('Home');
    await expect(page.locator('.op-tab').first()).toBeFocused();
  });

  test('opens the palette by keyboard, tracks the selection, and gives focus back', async ({ page }) => {
    await enterWorkspace(page);
    const records = page.locator('.nav-item', { hasText: 'Records' }).first();
    await records.focus();
    await page.keyboard.press('Control+k');
    const input = page.locator('.palette-input');
    await expect(input).toBeFocused();
    await expect(input).toHaveAttribute('role', 'combobox');
    await expect(page.locator('#palette-list')).toHaveAttribute('role', 'listbox');
    await input.fill('dorm');
    await page.keyboard.press('ArrowDown');
    const selected = page.locator('.palette-item[aria-selected="true"]');
    await expect(selected).toHaveCount(1);
    await expect(input).toHaveAttribute('aria-activedescendant', await selected.getAttribute('id') ?? '');
    await page.keyboard.press('Escape');
    await expect(page.locator('.palette-box')).toHaveCount(0);
    await expect(records).toBeFocused();
  });

  test('closes the account panel from its trigger and from Escape', async ({ page }) => {
    await enterWorkspace(page);
    const trigger = page.getByRole('button', { name: 'Account and settings' });
    await trigger.click();
    await expect(page.locator('.profile-panel')).toBeVisible();
    // Focus lands inside the panel, not on the canvas behind it.
    await expect(page.getByRole('tab', { name: 'Account' })).toBeFocused();
    // Arrow keys move selection and focus together, and only one tab is a stop.
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('tab', { name: 'Settings' })).toBeFocused();
    await expect(page.getByRole('tab', { name: 'Settings' })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Home');
    await expect(page.getByRole('tab', { name: 'Account' })).toBeFocused();
    await trigger.click();
    await expect(page.locator('.profile-panel')).toHaveCount(0);
    await trigger.click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.profile-panel')).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  test('closes the phone navigator with Escape but keeps the desktop pane', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await enterWorkspace(page);
    const toggle = page.getByRole('button', { name: 'Open navigation' });
    await toggle.click();
    await expect(page.locator('.context-nav')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.context-nav')).toHaveCount(0);
    await expect(toggle).toBeFocused();

    // A wide screen has a navigator pane, not a drawer: Escape leaves it alone.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForTimeout(300);
    await expect(page.locator('.context-nav')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.context-nav')).toBeVisible();
  });

  test('keeps the publish form inside the phone column', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await enterWorkspace(page);
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page.locator('.nav-item', { hasText: 'Community' }).click();
    await page.getByRole('button', { name: 'Publish a lesson' }).click();
    const form = page.locator('.op-form');
    await expect(form).toBeVisible();
    const note = page.locator('.op-form-actions .op-section-meta');
    const [formBox, noteBox] = await Promise.all([form.boundingBox(), note.boundingBox()]);
    expect(formBox).not.toBeNull();
    expect(noteBox).not.toBeNull();
    expect(noteBox!.x + noteBox!.width).toBeLessThanOrEqual(formBox!.x + formBox!.width);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  });

  test('opens the network graph from the operator navigator', async ({ page }) => {
    await enterWorkspace(page);
    await page.locator('.nav-item', { hasText: 'Network' }).first().click();
    await expect(page.locator('.net-title')).toHaveText('Network');
    await expect(page.locator('.net-canvas')).toBeVisible();
    // Cytoscape loads on demand and mounts its canvases inside the container.
    await expect(page.locator('.net-canvas canvas').first()).toBeVisible({ timeout: 30_000 });
  });

  test('opens Studio and validates the seeded workflow against the kernel', async ({ page }) => {
    await enterWorkspace(page);
    await page.locator('.rail-module-btn[data-module="studio"]').click();
    await expect(page.locator('.studio-title')).toHaveText('Workflow compiler');
    await expect(page.locator('.st-index-item').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.st-canvas-wrap')).toBeVisible();
    await page.getByRole('button', { name: 'Validate' }).click();
    await expect(page.locator('.st-console-status')).toHaveText('VALID', { timeout: 20_000 });
    await page.getByRole('button', { name: 'Assay' }).click();
    await expect(page.locator('.st-assay-summary')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.st-assay-steps li').first()).toBeVisible();
  });

  test('reads the Connect events and protocol views', async ({ page }) => {
    await enterWorkspace(page);
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await page.locator('.nav-item', { hasText: 'Events' }).first().click();
    await expect(page.locator('.cx-mast-title')).toHaveText('Events');
    await expect(page.locator('.cx-console')).toBeVisible();
    await page.locator('.nav-item', { hasText: 'Protocol' }).first().click();
    await expect(page.locator('.cx-mast-title')).toHaveText('Protocol');
    await expect(page.locator('.cx-console')).toBeVisible();
  });
});
