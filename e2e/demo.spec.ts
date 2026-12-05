import { expect, test } from '@playwright/test';

// INV-27, flag-on half (the flag-off half is tests/invariants/inv-27-demo.test.ts). playwright.config.ts starts the
// server with DEMO_MODE=1; e2e/global-setup.ts seeds the same database once per run, before any spec (D-86).

test('demo sign-in lands a seeded owner in their org', async ({ page }) => {
  await page.goto('/demo');
  await page.getByRole('button', { name: 'owner@acme.demo.test' }).click();
  await expect(page.getByRole('heading', { name: 'Your orgs' })).toBeVisible();
  await page.getByRole('link', { name: 'Acme Studio' }).click();
  await expect(page.getByRole('navigation')).toContainText('Acme Studio');
});
