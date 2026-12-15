// Throwaway visual check: boot e2e servers, sign in, screenshot the two surfaces.
import { chromium } from '@playwright/test';

const BASE = process.env.SHOT_URL ?? 'http://127.0.0.1:5199';
const OUT = process.env.SHOT_DIR ?? 'scripts/.shots';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});

await page.goto(BASE + '/');
await page.locator('.lp .pill-solid').click();
await page.locator('#au-email').fill('operator@e2e.aptlabs.local');
await page.locator('#au-password').fill('PilotE2E!2026');
await page.getByRole('button', { name: 'Sign in', exact: true }).click();
await page.locator('.op-title').waitFor();

const session = await (await page.request.get('/api/auth/session')).json();
await page.request.post('/api/organisations', {
  headers: { 'X-CSRF-Token': session.csrfToken },
  data: { name: 'Kericho Tea Board', kind: 'cooperative' },
});

await page.getByRole('button', { name: 'Connect', exact: true }).click();
await page.locator('.nav-item', { hasText: 'Connections' }).first().click();
await page.locator('.cx-mast-title').waitFor();
await page.getByLabel('Provider').selectOption({ label: 'Kenya Tea Development Agency' });
await page.getByLabel('External account or system').fill('ktda drop share 2026-11');
await page.getByLabel('Owning organisation').selectOption({ index: 1 });
await page.getByRole('textbox', { name: 'Scopes' }).fill('read:ktda:batches, read:ktda:laboratory');
await page.getByLabel('Class ceiling').selectOption('read');
await page.getByRole('checkbox', { name: 'Agent access' }).check();
await page.getByRole('button', { name: 'Open', exact: true }).click();
await page.waitForTimeout(1500);
await page.screenshot({ path: OUT + '/connections-1440.png', fullPage: true });

await page.setViewportSize({ width: 1000, height: 1000 });
await page.waitForTimeout(400);
await page.screenshot({ path: OUT + '/connections-1000.png', fullPage: true });

await page.setViewportSize({ width: 1440, height: 1000 });
await page.locator('.nav-item', { hasText: 'Community' }).first().click();
await page.locator('.op-community-layout').waitFor();
await page.waitForTimeout(600);
await page.screenshot({ path: OUT + '/community-1440.png', fullPage: true });
await page.locator('.op-community-card').first().click();
await page.keyboard.press('Tab');
await page.waitForTimeout(200);
await page.locator('[data-community-card]').nth(1).focus();
await page.keyboard.press('ArrowDown');
await page.waitForTimeout(200);
await page.screenshot({ path: OUT + '/community-selected.png', fullPage: false });

await page.setViewportSize({ width: 880, height: 1000 });
await page.waitForTimeout(400);
await page.screenshot({ path: OUT + '/community-880.png', fullPage: true });

await page.setViewportSize({ width: 390, height: 900 });
await page.waitForTimeout(400);
await page.screenshot({ path: OUT + '/community-390.png', fullPage: true });
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

console.log(JSON.stringify({ errors: errors.slice(0, 10), overflow }, null, 2));
await browser.close();
