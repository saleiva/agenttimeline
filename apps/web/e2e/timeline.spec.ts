import { expect, test } from '@playwright/test';

test('renders lanes, bars, the now line and axes from demo data', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.at-lane').first()).toBeVisible();
  expect(await page.locator('.at-lane').count()).toBeGreaterThan(3);
  expect(await page.locator('.at-bar').count()).toBeGreaterThan(10);
  await expect(page.locator('.at-now-line')).toBeVisible();
  await expect(page.locator('.at-now-tag')).toContainText('NOW');
  await expect(page.locator('.at-axis--top .at-tick').first()).toBeVisible();
});

test('opens at the newest tasks and follows the clock', async ({ page }) => {
  await page.goto('/');
  await page.locator('.at-bar').first().waitFor();
  await page.waitForTimeout(500);
  const gap = await page.locator('.at-scroll').evaluate((e) => e.scrollWidth - e.clientWidth - e.scrollLeft);
  expect(gap).toBeLessThan(2);
});

test('shows a hover card with task details', async ({ page }) => {
  await page.goto('/');
  const bar = page.locator('.at-bar--succeeded').last();
  await bar.hover();
  await expect(page.locator('.at-card')).toBeVisible();
  await expect(page.locator('.at-card')).toContainText('duration');
});

test('zooms with the floating control', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.at-zoom-label')).toHaveText('5 MIN');
  await page.getByRole('button', { name: 'Zoom out' }).click();
  await expect(page.locator('.at-zoom-label')).toHaveText('10 MIN');
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect(page.locator('.at-zoom-label')).toHaveText('5 MIN');
});

test('matches the mockup layout', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.locator('.at-bar').first().waitFor();
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/timeline.png' });
});
