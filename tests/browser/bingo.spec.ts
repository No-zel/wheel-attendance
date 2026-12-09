import { test, expect } from '@playwright/test';
import { config } from 'dotenv';
config({ quiet: true });

test('admin Bingo draws sync to a read-only projector and retain winners across rounds', async ({
  page,
  browser,
}) => {
  await page.goto('/login');
  await page.getByLabel('Email address').fill(process.env.SEED_ADMIN_EMAIL!);
  await page.getByLabel('Password', { exact: true }).fill(process.env.SEED_ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in to workspace' }).click();
  await expect(page).toHaveURL(/\/admin$/);
  const csrf = (await (await page.request.get('/api/auth/csrf')).json()).csrfToken;
  const code = `bingo-${Date.now()}`;
  const created = await page.request.post('/api/events', {
    headers: { 'X-CSRF-Token': csrf },
    data: {
      code,
      name: 'Bingo Celebration',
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
  await page.goto('/admin/bingo');
  await expect(page.getByRole('button', { name: 'Call O-75', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Start first round' }).click();
  await expect(page.getByRole('button', { name: 'Undo last call', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Draw next number' })).toBeEnabled();
  const display = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  try {
    await display.goto(`${new URL(page.url()).origin}/display/bingo/${code}`);
    await expect(display.getByRole('heading', { name: 'Middle row', exact: true })).toBeVisible();
    await expect(display.getByRole('button', { name: 'Draw next number' })).toHaveCount(0);
    await expect(display.locator('.bingo-board button')).toHaveCount(0);
    await expect(display.getByRole('button', { name: /Undo last call/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Call B-1', exact: true }).click();
    await page.getByRole('button', { name: 'Call O-75', exact: true }).click();
    await expect(display.locator('.bingo-ball strong')).toHaveText('75');
    await page.getByRole('button', { name: 'Undo last call (O-75)', exact: true }).click();
    await expect(display.locator('.bingo-ball strong')).toHaveText('1');
    await expect(page.getByRole('button', { name: 'Call O-75', exact: true })).toBeEnabled();
    await page.reload();
    await expect(page.locator('.bingo-ball strong')).toHaveText('1');
    await page.getByRole('button', { name: 'Undo last call (B-1)', exact: true }).click();
    await expect(display.locator('.bingo-latest p')).toHaveText('0 / 75 numbers called');
    await expect(page.getByRole('button', { name: 'Undo last call', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Call O-75', exact: true }).click();
    await expect(page.locator('.bingo-latest p')).toHaveText('1 / 75 numbers called');
    await expect(page.locator('.bingo-ball strong')).toHaveText('75');
    await expect(
      page.getByRole('button', { name: 'Call O-75, called', exact: true }),
    ).toBeDisabled();
    await page.reload();
    await expect(page.locator('.bingo-ball strong')).toHaveText('75');
    await expect(
      page.getByRole('button', { name: 'Call O-75, called', exact: true }),
    ).toBeDisabled();
    const ball = await page.locator('.bingo-ball strong').innerText();
    await expect(display.locator('.bingo-ball strong')).toHaveText(ball);
    await expect(display.locator('.bingo-number-row .latest')).toHaveText(ball);
    await page.getByLabel('Winner display name').fill('Ana Santos');
    await page.getByLabel('Amount or Prize', { exact: true }).fill('₱1,000');
    await page.getByLabel('I verified this card and pattern').check();
    await page.getByRole('button', { name: 'Record winner', exact: true }).click();
    await expect(display.locator('.bingo-winners')).toContainText('Ana Santos');
    await expect(display.locator('.bingo-winners')).toContainText('₱1,000');
    const congratulations = display.getByRole('dialog', { name: 'Congratulations!' });
    await expect(congratulations.getByRole('heading', { name: 'Congratulations!' })).toBeVisible();
    await expect(congratulations.locator('li')).toHaveCount(1);
    await expect(page.getByRole('dialog', { name: 'Congratulations!' })).toContainText(
      'Ana Santos',
    );
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Congratulations!' })).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Undo last call (O-75)', exact: true }),
    ).toBeDisabled();
    const additionalWinners = ['Ben Cruz', 'Carla Reyes', 'Diego Emmanuel de la Cruz'];
    for (const [index, name] of additionalWinners.entries()) {
      await page.getByLabel('Winner display name').fill(name);
      await page.getByLabel('Amount or Prize', { exact: true }).fill('₱1,000');
      await page.getByLabel('I verified this card and pattern').check();
      await page.getByRole('button', { name: 'Record winner', exact: true }).click();
      await page
        .getByRole('dialog', { name: 'Congratulations!' })
        .getByRole('button', { name: 'Close congratulations' })
        .click();
      await expect(congratulations.locator('li')).toHaveCount(index + 2);
      await expect(congratulations).toContainText(name);
      const cardBox = (await congratulations.boundingBox())!;
      for (const person of await congratulations.locator('li').all()) {
        const personBox = (await person.boundingBox())!;
        expect(personBox.x).toBeGreaterThanOrEqual(cardBox.x);
        expect(personBox.x + personBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width);
        expect(personBox.y + personBox.height).toBeLessThanOrEqual(cardBox.y + cardBox.height);
      }
      await display.screenshot({ path: `.local/qa/bingo-congratulations-${index + 2}.png` });
      if (index === 0) {
        await congratulations.getByRole('button', { name: 'Close congratulations' }).click();
        await expect(congratulations).toHaveCount(0);
        // Polling the unchanged state must not reopen a dismissed modal.
        await display.waitForResponse((response) =>
          response.url().endsWith(`/events/${code}/bingo`),
        );
        await expect(congratulations).toHaveCount(0);
      }
    }
    await display.reload();
    await expect(congratulations.locator('li')).toHaveCount(4);
    await display.setViewportSize({ width: 390, height: 844 });
    await expect(congratulations).toContainText('Diego Emmanuel de la Cruz');
    expect(await display.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await display.screenshot({
      path: '.local/qa/bingo-congratulations-mobile.png',
      fullPage: true,
    });
    await display.setViewportSize({ width: 1600, height: 900 });
    let blockedRequests = 0;
    await display.route('**/api/public/events/*/bingo', (route) => {
      blockedRequests++;
      return route.abort();
    });
    await expect.poll(() => blockedRequests).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Draw next number' }).click();
    await expect(page.locator('.bingo-latest p')).toHaveText('2 / 75 numbers called');
    const nextBall = await page.locator('.bingo-ball strong').innerText();
    expect(nextBall).not.toBe(ball);
    await expect(congratulations.locator('li')).toHaveCount(4);
    await display.unroute('**/api/public/events/*/bingo');
    await expect(display.locator('.bingo-ball strong')).toHaveText(nextBall);
    await expect(congratulations).toHaveCount(0);
    await page.reload();
    await expect(page.locator('.bingo-ball strong')).toHaveText(nextBall);
    await page.getByRole('combobox', { name: 'Pattern', exact: true }).selectOption('Blackout');
    await page.getByRole('button', { name: 'Start new round' }).click();
    await expect(display.getByRole('heading', { name: 'Blackout', exact: true })).toBeVisible();
    await expect(congratulations).toHaveCount(0);
    const patternPanel = display.locator('.bingo-active-pattern');
    const panelBox = (await patternPanel.boundingBox())!;
    const titleBox = (await patternPanel.locator('h2').boundingBox())!;
    const gridBox = (await patternPanel.locator('.bingo-pattern').boundingBox())!;
    const firstCell = (await patternPanel.locator('.bingo-pattern > span').first().boundingBox())!;
    const lastCell = (await patternPanel.locator('.bingo-pattern > span').last().boundingBox())!;
    expect(Math.abs(lastCell.x + lastCell.width - gridBox.x - gridBox.width)).toBeLessThan(1);
    expect(Math.abs(lastCell.y + lastCell.height - gridBox.y - gridBox.height)).toBeLessThan(1);
    expect(
      Math.abs((firstCell.x + lastCell.x + lastCell.width) / 2 - panelBox.x - panelBox.width / 2),
    ).toBeLessThan(1);
    expect(
      Math.abs((titleBox.y + lastCell.y + lastCell.height) / 2 - panelBox.y - panelBox.height / 2),
    ).toBeLessThan(1);
    await expect(display.locator('.bingo-latest p')).toHaveText('0 / 75 numbers called');
    await expect(page.getByRole('button', { name: 'Call O-75', exact: true })).toBeEnabled();
    await expect(display.locator('.bingo-winners')).toContainText('Ana Santos');
    await expect(display.locator('.bingo-winners')).toContainText('Middle row');
    const winnerBox = await display.locator('.bingo-winners li').first().boundingBox();
    expect(winnerBox).not.toBeNull();
    expect(winnerBox!.y + winnerBox!.height).toBeLessThanOrEqual(900);
    await page.screenshot({ path: '.local/qa/bingo-admin.png', fullPage: true });
    await display.screenshot({ path: '.local/qa/bingo-display.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: '.local/qa/bingo-mobile.png', fullPage: true });
  } finally {
    await display.close();
  }
});
