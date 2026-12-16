import { test, expect, type Page } from '@playwright/test';
import { config } from 'dotenv';
import {
  captureWheelNames,
  expectCachedWheelSpin,
  expectWheelLandedAtAnnouncement,
  expectWheelName,
  expectWheelWinner,
} from './wheelAssertions';

config({ quiet: true });
async function post(page: Page, path: string, data: object) {
  const csrf = (await (await page.request.get('/api/auth/csrf')).json()).csrfToken;
  return page.request.post(`/api${path}`, { data, headers: { 'X-CSRF-Token': csrf } });
}
test('admin pasted names drive a separate projector wheel, persist, and reveal the same pick', async ({
  page,
  browser,
}) => {
  test.setTimeout(65000);
  await page.goto('/login');
  await page.getByLabel('Email address').fill(process.env.SEED_ADMIN_EMAIL!);
  await page.getByLabel('Password', { exact: true }).fill(process.env.SEED_ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in to workspace' }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await captureWheelNames(page);
  const code = `name-picker-${Date.now()}`,
    created = await post(page, '/events', {
      code,
      name: 'Christmas Name Picker',
      venue: '',
      description: '',
      startsAt: '2027-03-10T18:00:00+08:00',
      spinDurationMs: 5000,
    });
  expect(created.status()).toBe(201);
  const eventId = (await created.json()).event.id;
  expect((await post(page, `/events/${eventId}/status`, { status: 'active' })).status()).toBe(200);
  // API setup changes the active event outside the UI's query cache.
  await page.goto('/admin/name-picker');
  await expect(page).toHaveURL(/\/admin\/name-picker$/);
  await expect(page.getByRole('spinbutton', { name: 'Spin duration (seconds)' })).toHaveValue('5');
  await page.getByRole('spinbutton', { name: 'Spin duration (seconds)' }).fill('6');
  await page
    .getByRole('textbox', { name: 'Display title', exact: true })
    .fill('Holiday Lucky Names');
  await page
    .getByRole('textbox', { name: 'Paste names', exact: true })
    .fill('Ana Santos, Ben Cruz\nCarla Reyes, ana santos, ,');
  await expect(page.getByText('3 unique names', { exact: false })).toBeVisible();
  await expect(
    page.getByRole('checkbox', { name: 'Ask to remove the picked name before the next roll' }),
  ).toBeChecked();
  await page.getByRole('button', { name: 'Save list & reset picks' }).click();
  await expect(page.getByRole('button', { name: 'Pick a name', exact: true })).toBeEnabled();
  await page.reload();
  await expect(page.getByRole('spinbutton', { name: 'Spin duration (seconds)' })).toHaveValue('6');
  await expect(page.getByRole('textbox', { name: 'Display title', exact: true })).toHaveValue(
    'Holiday Lucky Names',
  );
  await expect(page.locator('.wheel-stage h2')).toHaveText('Holiday Lucky Names');
  await expect(page.getByRole('textbox', { name: 'Paste names', exact: true })).toHaveValue(
    'Ana Santos\nBen Cruz\nCarla Reyes',
  );
  const display = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  let holdReveal = true;
  try {
    await display.route(`**/api/public/events/${code}/name-picker`, async (route) => {
      const response = await route.fetch(),
        state = await response.json();
      if (holdReveal && state.draw?.winner) {
        state.names = state.draw.wheelNames;
        state.draw.winner = null;
      }
      await route.fulfill({ response, json: state });
    });
    await captureWheelNames(display);
    await display.goto(`${new URL(page.url()).origin}/display/name-picker/${code}`);
    await expect(display.locator('.projector-prize h2')).toHaveText('Holiday Lucky Names');
    const prizeLabel = display.locator('.projector-prize p');
    await expect(prizeLabel).toHaveText('The Prize');
    await expect(prizeLabel).toHaveCSS('text-transform', 'none');
    await expect(display.locator('.projector-prize-icon .lucide-gift')).toBeVisible();
    await expect(display.locator('.projector-pool-count')).toContainText('3 Total Entries');
    await expectWheelName(display, 'Ana Santos');
    await page.getByRole('button', { name: 'Pick a name', exact: true }).click();
    await expect(display.locator('.projector-stage')).toHaveAttribute('data-phase', 'spinning');
    await expect(page.getByRole('textbox', { name: 'Paste names', exact: true })).toBeDisabled();
    await expect(display.locator('.projector-winner')).toHaveCount(0);
    await expect(page.locator('.winner-announcement h3')).toBeVisible({ timeout: 10000 });
    const name = await page.locator('.winner-announcement h3').innerText();
    await expectWheelLandedAtAnnouncement(page, name);
    // Even past the persisted deadline, a delayed reveal must not stop on a placeholder name.
    await expect(display.locator('.projector-stage')).toHaveAttribute('data-phase', 'spinning');
    await expect(display.locator('.projector-winner')).toHaveCount(0);
    await expectCachedWheelSpin(display);
    await display.screenshot({ path: '.local/qa/wheel-spinning-glow.png' });
    holdReveal = false;
    // Allow the longer landing and winner hold after the delayed reveal arrives.
    await expect(display.locator('.projector-winner h3')).toHaveText(name, { timeout: 10000 });
    await expect(display.locator('.projector-department')).toHaveCount(0);
    await expect(display.locator('.projector-prize h2')).toHaveText('Holiday Lucky Names');
    await expect(prizeLabel).toHaveText('The Prize');
    await expectWheelWinner(page, name);
    await expectWheelWinner(display, name);
    await expectWheelLandedAtAnnouncement(display, name);
    await expect(page.locator('.picker-history')).toContainText(name);
    await expect(page.locator('.raffle-pool-number strong')).toHaveText('3');
    await display.reload();
    await expect(display.locator('.projector-winner h3')).toHaveText(name);
    await page.getByRole('button', { name: 'Pick a name', exact: true }).click();
    const removal = page.getByRole('dialog', { name: 'Remove the picked name before rolling?' });
    await expect(removal).toContainText(name);
    await removal.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.locator('.raffle-pool-number strong')).toHaveText('3');
    const unchanged = await (await page.request.get(`/api/name-picker/${eventId}`)).json();
    await page.getByRole('button', { name: 'Pick a name', exact: true }).click();
    await removal.getByRole('button', { name: 'Keep and roll', exact: true }).click();
    await expect
      .poll(
        async () => (await (await page.request.get(`/api/name-picker/${eventId}`)).json()).draw.id,
      )
      .not.toBe(unchanged.draw.id);
    await expect(page.getByRole('button', { name: 'Pick a name', exact: true })).toBeEnabled({
      timeout: 10000,
    });
    await expect(page.locator('.raffle-pool-number strong')).toHaveText('3');
    const kept = await (await page.request.get(`/api/name-picker/${eventId}`)).json();
    expect(kept.names).toContain(name);
    await page.getByRole('button', { name: 'Pick a name', exact: true }).click();
    await removal.getByRole('button', { name: 'Remove and roll', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Pick a name', exact: true })).toBeEnabled({
      timeout: 10000,
    });
    const removed = await (await page.request.get(`/api/name-picker/${eventId}`)).json();
    expect(removed.names).not.toContain(kept.draw.winner.name);
    expect(removed.names).toHaveLength(2);
    await expect(page.locator('.raffle-pool-number strong')).toHaveText('2');
    await page.screenshot({ path: '.local/qa/name-picker-admin.png', fullPage: true });
    await display.screenshot({ path: '.local/qa/name-picker-display.png' });
    await page
      .getByRole('combobox', { name: 'Separate names by', exact: true })
      .selectOption('spaces');
    await page
      .getByRole('textbox', { name: 'Paste names', exact: true })
      .fill('Diego Ella Finn Diego');
    await page
      .getByRole('checkbox', { name: 'Ask to remove the picked name before the next roll' })
      .uncheck();
    await expect(page.getByRole('button', { name: 'Pick a name', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Save list & reset picks' }).click();
    await expect(display.locator('.projector-stage')).toHaveAttribute('data-phase', 'waiting');
    await expect(display.locator('.projector-pool-count')).toContainText('3 Total Entries');
    await expectWheelName(display, 'Diego');
    await expect(page.locator('.picker-history')).toContainText(name);
    await page.reload();
    await expect(
      page.getByRole('checkbox', { name: 'Ask to remove the picked name before the next roll' }),
    ).not.toBeChecked();
    await page.getByRole('button', { name: 'Pick a name', exact: true }).click();
    await expect(page.locator('.winner-announcement h3')).toBeVisible({ timeout: 10000 });
    const retainedWinner = await page.locator('.winner-announcement h3').innerText();
    await expect(display.locator('.projector-winner h3')).toHaveText(retainedWinner, {
      timeout: 10000,
    });
    await expect(page.locator('.raffle-pool-number strong')).toHaveText('3');
    await expect(page.getByRole('button', { name: 'Pick a name', exact: true })).toBeEnabled();
    const retainedState = await (await page.request.get(`/api/name-picker/${eventId}`)).json();
    expect(retainedState.names).toContain(retainedWinner);
    expect(retainedState.names).toHaveLength(3);
    expect((await (await page.request.get(`/api/raffle/${eventId}/state`)).json()).draw).toBeNull();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: '.local/qa/name-picker-mobile.png', fullPage: true });
  } finally {
    await display.close();
  }
});
