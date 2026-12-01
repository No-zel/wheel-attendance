import { test, expect, type Page } from '@playwright/test';
import { config } from 'dotenv';
config({ quiet: true });
const admin = process.env.SEED_ADMIN_EMAIL;
const adminPassword = process.env.SEED_ADMIN_PASSWORD;
const staff = process.env.SEED_STAFF_EMAIL;
const staffPassword = process.env.SEED_STAFF_PASSWORD;
if (!admin || !adminPassword || !staff || !staffPassword)
  throw new Error('Browser checks require the seeded development accounts in .env.');
async function login(page: Page, isStaff = false) {
  await page.goto('/login');
  await page.getByLabel('Email address').fill(isStaff ? staff! : admin!);
  await page
    .getByLabel('Password', { exact: true })
    .fill(isStaff ? staffPassword! : adminPassword!);
  await page.getByRole('button', { name: 'Sign in to workspace' }).click();
  await expect(page).toHaveURL(isStaff ? /\/station$/ : /\/admin$/);
}
test('admin sign-in, real overview, reload and read-only navigation', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page);
  await expect(page.getByText('Live · Server connected')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'A Christmas to Remember' })).toBeVisible();
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(7);
  await expect(page.locator('main > div')).toHaveCSS('opacity', '1');
  await page.screenshot({ path: '.local/qa/overview-desktop.png', fullPage: true });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Event overview' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Participants', exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Attendance', exact: true }).click();
  await page.getByLabel('Search attendance by name').fill('Alex Santos 001');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Alex Santos 001', exact: true })).toBeVisible();
  await expect(page.getByText('1 attendance records', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Prizes', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Holiday gift hamper' })).toBeVisible();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByText('connected', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
test('attendance QR modal is keyboard accessible', async ({ page }) => {
  await login(page);
  await page.getByRole('button', { name: 'Attendance QR' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByAltText('QR code for the event attendance page')).toBeVisible();
  await expect(page.getByLabel('Attendance link')).toHaveValue(
    new URL('/attendance/christmas-2026', page.url()).href,
  );
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
});
test('mobile layout fits viewport and navigation opens', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await expect(page.getByRole('heading', { name: 'Event overview' })).toBeVisible();
  expect(await page.locator('body').evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(page.locator('main > div')).toHaveCSS('opacity', '1');
  const mainWidth = await page.locator('.dashboard-aside').evaluate((el) => el.clientWidth);
  expect(
    await page.locator('.celebration-panel').evaluate((el) => el.clientWidth),
  ).toBeGreaterThanOrEqual(mainWidth - 2);
  await page.screenshot({ path: '.local/qa/overview-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('link', { name: 'Events', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/events$/);
  await expect(page.getByRole('heading', { name: 'Events', exact: true })).toBeVisible();
});
test('staff directory works and admin route redirects', async ({ page }) => {
  await login(page, true);
  await expect(page.getByRole('heading', { name: 'Registration station' })).toBeVisible();
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/station$/);
  await expect(
    page.getByRole('combobox', { name: 'Attendance status', exact: true }),
  ).toBeVisible();
});
test('public attendance and display reveal no private directory or controls', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/attendance/christmas-2026');
  await expect(page.locator('.public-background')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('.public-background')).toHaveCSS('pointer-events', 'none');
  await expect(page.locator('.public-background-particles')).toHaveAttribute(
    'data-effect',
    'reduced',
  );
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(page.locator('.public-background-particles')).toHaveAttribute(
    'data-effect',
    'ambient',
  );
  await expect(page.getByRole('heading', { name: 'Registration is closed' })).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
  await page.screenshot({ path: '.local/qa/attendance.png', fullPage: true });
  await page.goto('/display/christmas-2026');
  await expect(page.locator('.projector-stage')).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(0);
  await page.screenshot({ path: '.local/qa/display.png', fullPage: true });
});
test('logout removes access to the workspace', async ({ page }) => {
  await login(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/login$/);
});
