import { test, expect, type Page } from '@playwright/test';
import { config } from 'dotenv';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';

config({ quiet: true });
async function api(page: Page, path: string, data: object, method = 'POST') {
  const csrf = (await (await page.request.get('/api/auth/csrf')).json()).csrfToken;
  return page.request.fetch(`/api${path}`, { method, data, headers: { 'X-CSRF-Token': csrf } });
}

test('the selected prize name and image synchronize between admin wheel and /display/123 and survive reload', async ({
  page,
  browser,
}) => {
  await page.goto('/login');
  await page.getByLabel('Email address').fill(process.env.SEED_ADMIN_EMAIL!);
  await page.getByLabel('Password', { exact: true }).fill(process.env.SEED_ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in to workspace' }).click();
  await expect(page).toHaveURL(/\/admin$/);
  const created = await api(page, '/events', {
    code: '123',
    name: 'Prize selection rehearsal',
    startsAt: '2027-01-10T18:00:00+08:00',
    venue: '',
    description: '',
    spinDurationMs: 5000,
  });
  expect(created.status()).toBe(201);
  const eventId = (await created.json()).event.id,
    activation = await api(page, `/events/${eventId}/status`, { status: 'active' });
  expect(activation.status()).toBe(200);
  const event = (await activation.json()).event;
  expect(
    (await api(page, `/events/${eventId}`, { ...event, registrationOpen: true }, 'PUT')).status(),
  ).toBe(200);
  const csrf = (await (await page.request.get('/api/auth/csrf')).json()).csrfToken;
  expect(
    (
      await page.request.post(`/api/attendance/${eventId}/register`, {
        headers: { 'X-CSRF-Token': csrf },
        multipart: { requestId: randomUUID(), name: 'Preview Guest', department: 'QA' },
      })
    ).status(),
  ).toBe(201);
  const prizes: { id: string; name: string }[] = [];
  for (const [index, name] of ['First prize', 'Second prize', 'Prize without an image'].entries()) {
    const response = await api(page, '/prizes', {
      eventId,
      name,
      category: 'Major Prize',
      quantity: 2,
      drawOrder: index + 1,
    });
    expect(response.status()).toBe(201);
    const prize = (await response.json()).prize;
    prizes.push({ id: prize.id, name });
    if (index < 2) {
      const image = await sharp({
        create: { width: 60, height: 60, channels: 3, background: index ? '#416a7e' : '#c9a45c' },
      })
        .png()
        .toBuffer();
      expect(
        (
          await page.request.post(`/api/prizes/${prize.id}/image?eventId=${eventId}`, {
            headers: { 'X-CSRF-Token': csrf },
            multipart: { file: { name: 'prize.png', mimeType: 'image/png', buffer: image } },
          })
        ).status(),
      ).toBe(204);
    }
  }
  const [first, second, third] = prizes as [
      (typeof prizes)[number],
      (typeof prizes)[number],
      (typeof prizes)[number],
    ],
    display = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  try {
    await page.goto('/admin/wheel');
    await display.goto(`${new URL(page.url()).origin}/display/123`);
    const select = page.getByRole('combobox', { name: 'Prize to draw', exact: true }),
      header = page.locator('.wheel-stage h2'),
      branding = display.locator('.projector-prize h2');
    await expect(header).toHaveText(first.name);
    await expect(branding).toHaveText(first.name);
    const announcement = display.locator('.projector-prize-announcement');
    await expect(announcement).toHaveCount(0);
    await select.selectOption(second.id);
    await expect(header).toHaveText(second.name);
    await expect(branding).toHaveText(second.name);
    await expect(announcement.getByRole('heading')).toHaveText(second.name);
    await expect(announcement.getByRole('img')).toHaveAttribute(
      'src',
      new RegExp(`/prizes/${second.id}/image`),
    );
    const { artHeight, imageHeight } = await announcement.evaluate((element) => ({
      // Measure both boxes in the same frame while their parent is animating.
      artHeight: element.querySelector('.projector-prize-announcement-art')!.getBoundingClientRect()
        .height,
      imageHeight: element.querySelector('img')!.getBoundingClientRect().height,
    }));
    expect(imageHeight).toBeLessThanOrEqual(artHeight + 1);
    await expect(announcement).toHaveCSS('opacity', '1');
    await display.screenshot({ path: '.local/qa/prize-announcement.png' });
    await expect(page.locator('.draw-prize-thumb')).toHaveAttribute(
      'src',
      new RegExp(`/prizes/${second.id}/image`),
    );
    await expect(display.locator('.projector-prize img')).toHaveAttribute(
      'src',
      new RegExp(`/prizes/${second.id}/image`),
    );
    await select.selectOption(third.id);
    await expect(header).toHaveText(third.name);
    await expect(branding).toHaveText(third.name);
    await expect(announcement.getByRole('heading')).toHaveText(third.name);
    await expect(announcement.getByRole('img')).toHaveCount(0);
    await expect(announcement).toHaveCount(0, { timeout: 7000 });
    await expect(page.locator('.draw-prize-thumb')).toHaveCount(0);
    await expect(display.locator('.projector-prize img')).toHaveCount(0);
    await page.reload();
    await display.reload();
    await expect(select).toHaveValue(third.id);
    await expect(header).toHaveText(third.name);
    await expect(branding).toHaveText(third.name);
    await expect(announcement).toHaveCount(0);
    await select.selectOption(second.id);
    await expect(header).toHaveText(second.name);
    await expect(branding).toHaveText(second.name);
    await page.getByRole('button', { name: 'Start the draw', exact: true }).click();
    await expect(select).toBeDisabled();
    await expect(announcement).toHaveCount(0);
    expect((await api(page, `/raffle/${eventId}/selection`, { prizeId: first.id })).status()).toBe(
      409,
    );
    const saved = (await (await page.request.get(`/api/raffle/${eventId}/state`)).json()).draw;
    expect(saved.prizeId).toBe(second.id);
    expect(Date.parse(saved.revealAt) - Date.parse(saved.startsAt)).toBe(4100);
    const settledAt = await Promise.all(
      [page, display].map((surface) =>
        surface.evaluate(
          () =>
            new Promise<number>((resolve) => {
              const face = document.querySelector<HTMLCanvasElement>('.wheel-face')!;
              const observer = new MutationObserver(() => {
                if (face.dataset.motion === 'settled') {
                  observer.disconnect();
                  resolve(Date.now());
                }
              });
              if (face.dataset.motion === 'settled') resolve(Date.now());
              else observer.observe(face, { attributes: true, attributeFilter: ['data-motion'] });
            }),
        ),
      ),
    );
    for (const finished of settledAt) {
      // Includes result delivery and braking, with a small allowance for CI scheduling.
      expect(finished - Date.parse(saved.startsAt)).toBeGreaterThanOrEqual(4900);
      expect(finished - Date.parse(saved.startsAt)).toBeLessThan(5750);
    }
    await expect(page.getByRole('button', { name: 'Confirm winner', exact: true })).toBeVisible({
      timeout: 10000,
    });
    expect((await api(page, `/raffle/${eventId}/selection`, { prizeId: first.id })).status()).toBe(
      409,
    );
    await page.getByRole('button', { name: 'Confirm winner', exact: true }).click();
    await expect(select).toBeEnabled();
    await select.selectOption(first.id);
    await expect(header).toHaveText(first.name);
    await expect(branding).toHaveText(first.name);
    await expect(display.locator('.projector-stage')).toHaveAttribute('data-phase', 'waiting');
    await expect(display.locator('.projector-winner')).toHaveCount(0);
    await expect(page.locator('.draw-prize-thumb')).toHaveAttribute(
      'src',
      new RegExp(`/prizes/${first.id}/image`),
    );
    const history = (await (await page.request.get(`/api/raffle/${eventId}/history`)).json()).items;
    expect(history[0].id).toBe(saved.id);
    expect(history[0].prizeId).toBe(second.id);
    expect(history[0].winner).not.toBeNull();
    await page.reload();
    await display.reload();
    await expect(header).toHaveText(first.name);
    await expect(branding).toHaveText(first.name);
    await page.screenshot({ path: '.local/qa/selected-prize-admin.png', fullPage: true });
    await display.screenshot({ path: '.local/qa/selected-prize-display.png', fullPage: true });
  } finally {
    await display.close();
  }
});
