import { test, expect, type Page } from '@playwright/test';
import { config } from 'dotenv';
import { randomUUID } from 'node:crypto';
import {
  captureWheelNames,
  expectWheelLandedAtAnnouncement,
  expectCachedWheelSpin,
  expectWheelName,
  expectWheelWinner,
} from './wheelAssertions';
config({ quiet: true });
let eventId = '',
  prizeId = '',
  drawId = '',
  winnerName = '';
const code = `raffle-rehearsal-${Date.now()}`;
async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Email address').fill(process.env.SEED_ADMIN_EMAIL!);
  await page.getByLabel('Password', { exact: true }).fill(process.env.SEED_ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in to workspace' }).click();
  await expect(page).toHaveURL(/\/admin$/);
}
async function api(page: Page, path: string, body: object) {
  const csrf = (await (await page.request.get('/api/auth/csrf')).json()).csrfToken;
  return page.request.post(`/api${path}`, { data: body, headers: { 'X-CSRF-Token': csrf } });
}
test.describe.serial('Phase 3 raffle rehearsal', () => {
  test('prize management creates a stock-controlled award for an event', async ({ page }) => {
    await login(page);
    let response = await api(page, '/events', {
      code,
      name: 'Raffle rehearsal',
      startsAt: '2027-02-10T18:00:00+08:00',
      venue: 'Main hall',
      description: 'Private raffle rehearsal',
      theme: 'christmas',
      presentOnly: false,
      spinDurationMs: 5000,
    });
    expect(response.status()).toBe(201);
    eventId = (await response.json()).event.id;
    response = await api(page, `/events/${eventId}/status`, { status: 'active' });
    expect(response.status()).toBe(200);
    response = await api(page, '/participants/import/commit', {
      eventId,
      rows: Array.from({ length: 300 }, (_, i) => ({
        employeeId: `DEMO-${String(i + 1).padStart(4, '0')}`,
        firstName: 'Existing',
        lastName: 'Profile',
      })),
    });
    expect(response.status()).toBe(201);
    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Raffle rehearsal', exact: true }),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Prizes', exact: true }).click();
    await page.getByRole('button', { name: 'Add prize', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Spin duration (seconds)')).toHaveValue('5');
    await dialog.getByLabel('Spin duration (seconds)').fill('6');
    await dialog.getByLabel('Prize name', { exact: true }).fill('Rehearsal grand prize');
    await dialog
      .getByRole('combobox', { name: 'Category', exact: true })
      .selectOption('Grand Prize');
    await dialog.getByLabel('Quantity', { exact: true }).fill('2');
    await dialog.getByLabel('Draw order', { exact: true }).fill('1');
    await dialog.getByRole('button', { name: 'Save prize' }).click();
    await expect(dialog).not.toBeVisible();
    await expect(page.getByRole('heading', { name: 'Rehearsal grand prize' })).toBeVisible();
    await expect(page.getByText('2 remaining', { exact: true })).toBeVisible();
    const prizes = await page.request.get(`/api/prizes?eventId=${eventId}`);
    prizeId = (await prizes.json()).items[0].id;
    await page.screenshot({ path: '.local/qa/phase3-prizes.png', fullPage: true });
  });
  test('Canvas draw is saved before animation and public refresh recovers the same result', async ({
    page,
    browser,
  }) => {
    const errors: string[] = [];
    await captureWheelNames(page);
    page.on('pageerror', (e) => errors.push(e.message));
    await login(page);
    await page.getByRole('link', { name: 'Wheel Picker', exact: true }).click();
    await expect(page.locator('.raffle-pool-number strong')).toHaveText('300');
    const pool = (
      await (await page.request.get(`/api/raffle/${eventId}/pool?prizeId=${prizeId}`)).json()
    ).items;
    await expectWheelName(page, pool[0].name);
    const display = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    await captureWheelNames(display);
    try {
      await display.goto(`${new URL(page.url()).origin}/display/${code}`);
      await expect(
        display.getByRole('heading', { name: 'Wonderful moments are on their way.' }),
      ).toBeVisible();
      await expectWheelName(display, pool[0].name);
      await page.getByRole('button', { name: 'Start the draw', exact: true }).click();
      await expect(
        page.getByText('The winner is saved. Waiting for the server’s reveal.'),
      ).toBeVisible();
      let state = await (await page.request.get(`/api/raffle/${eventId}/state`)).json();
      await expectCachedWheelSpin(page);
      expect(state.draw.winner).toBeNull();
      drawId = state.draw.id;
      expect(
        (await (await display.request.get(`/api/public/events/${code}/raffle`)).json()).draw.winner,
      ).toBeNull();
      await display.reload();
      await expect(
        display.getByRole('img', {
          name: 'Participant name wheel spinning; waiting for the server-selected winner',
        }),
      ).toBeVisible();
      await page.reload();
      await expect(page.getByRole('button', { name: 'Confirm winner', exact: true })).toBeVisible({
        timeout: 10000,
      });
      state = await (await page.request.get(`/api/raffle/${eventId}/state`)).json();
      expect(state.draw.id).toBe(drawId);
      winnerName = state.draw.winner.name;
      await expect(display.getByRole('heading', { name: winnerName, exact: true })).toBeVisible();
      await expectWheelWinner(page, winnerName);
      await expectWheelWinner(display, winnerName);
      await expectWheelLandedAtAnnouncement(page, winnerName);
      await expectWheelLandedAtAnnouncement(display, winnerName);
      await expect(display.getByRole('button')).toHaveCount(0);
      expect(
        await display.locator('body').evaluate((body) => body.scrollHeight),
      ).toBeLessThanOrEqual(900);
      await page.screenshot({ path: '.local/qa/phase3-wheel.png', fullPage: true });
      await display.screenshot({ path: '.local/qa/phase3-display.png', fullPage: true });
      await page.getByRole('button', { name: 'Confirm winner', exact: true }).click();
      await expect(
        page.getByRole('button', { name: 'Confirm prize claim', exact: true }),
      ).toBeVisible();
      expect(errors).toEqual([]);
    } finally {
      await display.close();
    }
  });
  test('confirmed winner can be redrawn with reason and original audit history remains', async ({
    page,
  }) => {
    await login(page);
    await page.getByRole('link', { name: 'Winners', exact: true }).click();
    const original = page
      .locator('.winner-history-card')
      .filter({ has: page.getByText(`Draw ${drawId}`, { exact: true }) });
    await original.getByRole('button', { name: 'Request audited redraw' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Redraw reason').fill('Recipient did not respond after repeated calls');
    await dialog.getByRole('button', { name: 'Request redraw and stay idle' }).click();
    await expect(dialog).not.toBeVisible();
    await expect(original.getByText('redrawn', { exact: true })).toBeVisible();
    await expect(page.locator('.winner-history-card')).toHaveCount(1);
    expect((await (await page.request.get(`/api/raffle/${eventId}/state`)).json()).draw).toBeNull();
    await page.goto('/admin/wheel');
    await expect(page.getByRole('button', { name: 'Start the draw', exact: true })).toBeEnabled();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Start the draw', exact: true })).toBeEnabled();
    expect(
      (await (await page.request.get(`/api/public/events/${code}/raffle`)).json()).draw,
    ).toBeNull();
    await page.getByRole('button', { name: 'Start the draw', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Confirm winner', exact: true })).toBeVisible({
      timeout: 10000,
    });
    const state = await (await page.request.get(`/api/raffle/${eventId}/state`)).json();
    expect(state.draw.previousDrawId).toBe(drawId);
    expect(state.draw.winner.name).not.toBe(winnerName);
    await page.getByRole('button', { name: 'Confirm winner', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm prize claim', exact: true }).click();
    await page.goto('/admin/winners');
    await expect(page.getByText('claimed', { exact: true })).toBeVisible();
    await original.getByRole('button', { name: 'Inspect snapshot & audit' }).click();
    const snapshot = page.getByRole('dialog');
    await expect(snapshot.getByText('300 participants', { exact: true })).toBeVisible();
    await expect(
      snapshot.getByText('Recipient did not respond after repeated calls', { exact: true }),
    ).toBeVisible();
    await expect(
      snapshot.getByRole('cell', { name: 'Selected winner', exact: true }),
    ).toBeVisible();
    await snapshot.getByRole('button', { name: 'Close dialog' }).click();
    await page.screenshot({ path: '.local/qa/phase3-winners.png', fullPage: true });
  });
  test('mobile wheel layout fits and duplicate request IDs do not create duplicate awards', async ({
    page,
  }) => {
    await login(page);
    const requestId = randomUUID(),
      first = await api(page, `/raffle/${eventId}/draw`, { prizeId, requestId });
    expect(first.status()).toBe(201);
    const retry = await api(page, `/raffle/${eventId}/draw`, { prizeId, requestId });
    expect(retry.status()).toBe(201);
    expect((await retry.json()).draw.id).toBe((await first.json()).draw.id);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/admin/wheel');
    await expect(
      page.getByRole('img', { name: /Participant name wheel|Raffle wheel with participant names/ }),
    ).toBeVisible();
    expect(await page.locator('body').evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await expect(page.getByRole('button', { name: 'Confirm winner', exact: true })).toBeVisible({
      timeout: 10000,
    });
    await page.screenshot({ path: '.local/qa/phase3-wheel-mobile.png', fullPage: true });
    await page.getByRole('button', { name: 'Confirm winner', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm prize claim', exact: true }).click();
    await expect(page.getByText('PRIZE CLAIMED', { exact: true })).toBeVisible();
    const prizes = await (await page.request.get(`/api/prizes?eventId=${eventId}`)).json();
    expect(prizes.items[0].remaining).toBe(0);
    expect(prizes.items[0].claimed).toBe(2);
  });
});
