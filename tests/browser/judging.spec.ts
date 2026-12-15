import { test, expect } from '@playwright/test';
import { config } from 'dotenv';
config({ quiet: true });

test('judge QR opens a mobile scorecard and published winners reach the projector', async ({
  page,
  browser,
}) => {
  test.setTimeout(60000);
  await page.goto('/login');
  await page.getByLabel('Email address').fill(process.env.SEED_ADMIN_EMAIL!);
  await page.getByLabel('Password', { exact: true }).fill(process.env.SEED_ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in to workspace' }).click();
  await expect(page).toHaveURL(/\/admin$/);
  const csrf = (await (await page.request.get('/api/auth/csrf')).json()).csrfToken;
  const code = `dance-${Date.now()}`;
  const created = await page.request.post('/api/events', {
    headers: { 'X-CSRF-Token': csrf },
    data: {
      code,
      name: 'Dance Championship',
      venue: '',
      description: '',
      startsAt: '2027-03-10T18:00:00+08:00',
    },
  });
  expect(created.status()).toBe(201);
  const eventId = (await created.json()).event.id;
  expect(
    (
      await page.request.post(`/api/events/${eventId}/status`, {
        headers: { 'X-CSRF-Token': csrf },
        data: { status: 'active' },
      })
    ).status(),
  ).toBe(200);
  await page.goto('/admin/judging');
  await page.getByLabel('Contest title').fill('Dance Championship');
  await page
    .getByLabel('Dance teams / contestants')
    .fill('Rhythm Collective\nThe Motion Crew\nStep Society');
  await page.getByLabel('Judges', { exact: true }).fill('Alex Santos');
  await page.getByRole('button', { name: 'Create contest', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open judging', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Generate QR', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('img')).toBeVisible();
  const invitation = await dialog.getByLabel('Private invitation link').inputValue();
  expect(invitation).toMatch(/\/judge#[a-f0-9]{64}$/);
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Open judging', exact: true }).click();
  const close = page.getByRole('button', { name: 'Close & calculate results', exact: true });
  await expect(close).toBeDisabled();
  const judge = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const display = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  try {
    await judge.goto(invitation);
    await expect(judge.getByLabel('Select performance')).toBeVisible();
    await expect(judge).toHaveURL(/\/judge$/);
    await expect(judge.locator('.judge-total')).toContainText('1.00 / 10');
    await expect(judge.getByText('% of total', { exact: false })).toHaveCount(0);
    for (const name of ['Choreography', 'Execution & technique', 'Creativity', 'Stage presence']) {
      const slider = judge.getByRole('slider', { name: `${name} score` });
      await expect(slider).toHaveAttribute('min', '1');
      await expect(slider).toHaveAttribute('max', '10');
      await slider.focus();
      await slider.press('End');
      await slider.press('ArrowLeft');
    }
    await expect(judge.locator('.judge-score-preview').first()).toHaveText('9 / 10');
    await expect(judge.locator('.judge-total')).toContainText('9.00 / 10');
    await judge.screenshot({ path: '.local/qa/judging-phone.png', fullPage: true });
    expect(
      await judge.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await judge.getByRole('button', { name: 'Review scorecard' }).click();
    await judge.getByRole('button', { name: 'Keep editing' }).click();
    await expect(judge.getByRole('group', { name: 'Confirm final scorecard' })).toHaveCount(0);
    await judge.getByRole('button', { name: 'Review scorecard' }).click();
    await judge.getByRole('button', { name: 'Confirm & submit' }).click();
    await expect(judge.getByText('Submitted & locked', { exact: true })).toBeVisible();
    await judge.reload();
    await expect(judge.getByText('Submitted & locked', { exact: true })).toBeVisible();
    await expect(judge.getByRole('slider').first()).toBeDisabled();
    await expect(judge.locator('.judge-total')).toContainText('9.00 / 10');
    await judge.getByLabel('Select performance').selectOption('1');
    for (const name of ['Choreography', 'Execution & technique', 'Creativity', 'Stage presence']) {
      const slider = judge.getByRole('slider', { name: `${name} score` });
      await slider.focus();
      await slider.press('End');
      await slider.press('ArrowLeft');
      await slider.press('ArrowLeft');
    }
    await judge.getByRole('button', { name: 'Review scorecard' }).click();
    await judge.getByRole('button', { name: 'Confirm & submit' }).click();
    await expect(judge.getByText('Submitted & locked', { exact: true })).toBeVisible();
    await judge.getByLabel('Select performance').selectOption('2');
    for (const name of ['Choreography', 'Execution & technique', 'Creativity', 'Stage presence']) {
      const slider = judge.getByRole('slider', { name: `${name} score` });
      await slider.focus();
      await slider.press('End');
      await slider.press('ArrowLeft');
      await slider.press('ArrowLeft');
      await slider.press('ArrowLeft');
    }
    await judge.getByRole('button', { name: 'Review scorecard' }).click();
    await judge.getByRole('button', { name: 'Confirm & submit' }).click();
    await expect(judge.getByText('All scorecards submitted.', { exact: false })).toBeVisible();
    await display.goto(`${new URL(page.url()).origin}/display/judging`);
    await expect(display.getByRole('heading', { name: 'The judges are scoring' })).toBeVisible();
    const centered = await display.locator('.judging-projector').evaluate((projector) => {
      const title = projector.querySelector('header')!.getBoundingClientRect();
      const waiting = projector.querySelector('.judging-waiting')!.getBoundingClientRect();
      return Math.abs((title.top + waiting.bottom) / 2 - window.innerHeight / 2);
    });
    expect(centered).toBeLessThan(2);
    await expect(display.getByText('Rhythm Collective', { exact: true })).toHaveCount(0);
    await expect(close).toBeEnabled();
    await close.click();
    await expect(page.getByRole('button', { name: 'Tease 3rd place', exact: true })).toBeVisible();
    await expect(page.locator('.judging-rankings')).toHaveCount(0);
    await page.screenshot({ path: '.local/qa/judging-admin.png', fullPage: true });
    await expect(display.getByText('Rhythm Collective', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Tease 3rd place', exact: true }).click();
    await expect(display.locator('.judging-reveal-suspense')).toBeVisible();
    await expect(display.getByRole('heading', { name: 'Step Society', exact: true })).toHaveCount(
      0,
    );
    await display.reload();
    await expect(display.locator('.judging-reveal-suspense')).toBeVisible();
    await expect(display.getByRole('heading', { name: 'Step Society', exact: true })).toHaveCount(
      0,
    );
    await page.reload();
    await page.getByRole('button', { name: 'Reveal 3rd place', exact: true }).click();
    await expect(display.getByRole('heading', { name: 'Step Society', exact: true })).toBeVisible();
    await expect(display.locator('.judging-winner-reveal')).toHaveAttribute('data-place', 'third');
    await expect(
      display.getByRole('heading', { name: 'Rhythm Collective', exact: true }),
    ).toHaveCount(0);
    await expect(
      display.getByRole('heading', { name: 'The Motion Crew', exact: true }),
    ).toHaveCount(0);
    await display.reload();
    await expect(display.getByRole('heading', { name: 'Step Society', exact: true })).toBeVisible();
    await expect(display.locator('.judging-reveal-suspense')).toHaveCount(0);
    await expect(display.locator('.judging-reveal-confetti')).toHaveCount(0);
    await display.emulateMedia({ reducedMotion: 'reduce' });
    await page.getByRole('button', { name: 'Tease 2nd place', exact: true }).click();
    await expect(display.locator('.judging-reveal-suspense')).toBeVisible();
    await expect(
      display.getByRole('heading', { name: 'The Motion Crew', exact: true }),
    ).toHaveCount(0);
    await page.getByRole('button', { name: 'Reveal 2nd place', exact: true }).click();
    await expect(
      display.getByRole('heading', { name: 'The Motion Crew', exact: true }),
    ).toBeVisible();
    await expect(
      display.getByRole('heading', { name: 'Rhythm Collective', exact: true }),
    ).toHaveCount(0);
    await expect(display.locator('.judging-reveal-suspense')).toHaveCount(0);
    await expect(display.locator('.judging-reveal-confetti')).toHaveCount(0);
    await display.emulateMedia({ reducedMotion: 'no-preference' });
    await page.getByRole('button', { name: 'Tease Champion', exact: true }).click();
    await expect(display.locator('.judging-reveal-suspense')).toBeVisible();
    const introBounds = await display.locator('.judging-reveal-stage').boundingBox();
    // The teaser must never advance on a local timer.
    await display.waitForTimeout(2200);
    await expect(display.locator('.judging-reveal-suspense')).toBeVisible();
    await expect(
      display.getByRole('heading', { name: 'Rhythm Collective', exact: true }),
    ).toHaveCount(0);
    await page.getByRole('button', { name: 'Reveal Champion', exact: true }).click();
    await expect(
      display.getByRole('heading', { name: 'Rhythm Collective', exact: true }),
    ).toBeVisible();
    await expect(display.locator('.champion')).toContainText('9.00 / 10');
    await expect(display.locator('.judging-reveal-place')).toHaveText('Champion');
    const winnerBounds = await display.locator('.judging-reveal-stage').boundingBox();
    expect(introBounds).not.toBeNull();
    expect(winnerBounds).not.toBeNull();
    expect(Math.abs(winnerBounds!.y - introBounds!.y)).toBeLessThan(1);
    expect(Math.abs(winnerBounds!.height - introBounds!.height)).toBeLessThan(1);
    await expect(display.locator('.judging-reveal-trophy')).toHaveCSS(
      'animation-name',
      'judging-trophy-glow',
    );
    await expect(display.locator('.judging-reveal-confetti')).toBeVisible();
    await display.screenshot({ path: '.local/qa/judging-winner-reveal.png', fullPage: true });
    await page.getByRole('button', { name: 'Show full results', exact: true }).click();
    await expect(display.locator('.judging-rankings li')).toHaveCount(3);
    await expect(display.getByRole('button', { name: 'Show full results' })).toHaveCount(0);
    await display.screenshot({ path: '.local/qa/judging-projector.png', fullPage: true });
  } finally {
    await judge.close();
    await display.close();
  }
});
