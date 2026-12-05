import { expect, type Page, test } from '@playwright/test';

async function enterWorkspace(page: Page) {
  await page.goto('/');
  // A visitor meets the landing first, then the access step, then the door.
  await page.getByRole('button', { name: 'Start building', exact: true }).click();
  const demo = page.getByRole('button', { name: 'Enter the demo workspace' });
  await demo.waitFor();
  // The access card enters over ~840ms. Clicking mid-animation makes the
  // actionability check chase a moving box; let the animations settle first.
  await page.evaluate(async () => {
    await Promise.race([
      Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))),
      new Promise((resolve) => setTimeout(resolve, 1200)),
    ]);
  });
  await demo.click();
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

  test('opens field mode at phone width and leaves it from the header', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await enterWorkspace(page);
    await page.getByLabel('Open offline-first field mode').click();
    await expect(page.locator('.field-head-title')).toContainText('APT-LABS FIELD SURFACE');
    // The demo mandate governs workflows, not field capture: the surface says
    // so and never offers a capture action this session cannot complete.
    await expect(page.locator('.field-mandate')).toContainText('View only under this mandate');
    await expect(page.getByRole('button', { name: /Capture, Hash/ })).toHaveCount(0);
    // The header's actions wrap under the title instead of pushing it into a
    // one-word column, and the page never scrolls sideways.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    const exit = page.getByRole('button', { name: 'Exit Field Mode' });
    await expect(exit).toBeInViewport();
    await exit.click();
    await expect(page.locator('.op-title')).toHaveText('Today');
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
});
