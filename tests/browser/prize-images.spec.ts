import { test, expect } from '@playwright/test';
import { config } from 'dotenv';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';

config({ quiet: true });

test('portrait, landscape and square prize previews stay inside their artwork area', async ({
  page,
}) => {
  await page.goto('/login');
  await page.getByLabel('Email address').fill(process.env.SEED_ADMIN_EMAIL!);
  await page.getByLabel('Password', { exact: true }).fill(process.env.SEED_ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in to workspace' }).click();
  await expect(page).toHaveURL(/\/admin$/);
  const csrf = (await (await page.request.get('/api/auth/csrf')).json()).csrfToken,
    headers = { 'X-CSRF-Token': csrf };
  const created = await page.request.post('/api/events', {
    headers,
    data: {
      code: `prize-images-${randomUUID()}`,
      name: 'Prize preview rehearsal',
      startsAt: '2027-01-10T18:00:00+08:00',
      venue: '',
      description: '',
    },
  });
  expect(created.status()).toBe(201);
  const eventId = (await created.json()).event.id;
  expect(
    (
      await page.request.post(`/api/events/${eventId}/status`, {
        headers,
        data: { status: 'active' },
      })
    ).status(),
  ).toBe(200);
  for (const [index, [width, height]] of (
    [
      [320, 1600],
      [1600, 320],
      [1024, 1024],
    ] as const
  ).entries()) {
    const response = await page.request.post('/api/prizes', {
      headers,
      data: {
        eventId,
        name: ['Portrait prize', 'Landscape prize', 'Square prize'][index],
        description: 'Prize information stays below the image preview.',
        category: 'Major Prize',
        quantity: 3,
        drawOrder: index + 1,
      },
    });
    expect(response.status()).toBe(201);
    const prizeId = (await response.json()).prize.id,
      image = await sharp({
        create: {
          width,
          height,
          channels: 3,
          background: ['#c9a45c', '#561c24', '#5e7765'][index]!,
        },
      })
        .png()
        .toBuffer();
    expect(
      (
        await page.request.post(`/api/prizes/${prizeId}/image?eventId=${eventId}`, {
          headers,
          multipart: { file: { name: 'prize.png', mimeType: 'image/png', buffer: image } },
        })
      ).status(),
    ).toBe(204);
  }
  await page.goto('/admin/prizes');
  await expect(page.locator('.prize-card')).toHaveCount(3);
  for (const [width, height] of [
    [1920, 1080],
    [1024, 768],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const card of await page.locator('.prize-card').all()) {
      const image = card.locator('.prize-art img');
      await expect(image).toBeVisible();
      await expect
        .poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);
      const artwork = (await card.locator('.prize-art').boundingBox())!,
        preview = (await image.boundingBox())!,
        information = (await card.locator('.section-kicker').boundingBox())!;
      expect(preview.x).toBeGreaterThanOrEqual(artwork.x);
      expect(preview.y).toBeGreaterThanOrEqual(artwork.y);
      expect(preview.x + preview.width).toBeLessThanOrEqual(artwork.x + artwork.width);
      expect(preview.y + preview.height).toBeLessThanOrEqual(artwork.y + artwork.height);
      expect(information.y).toBeGreaterThanOrEqual(preview.y + preview.height);
    }
    expect(await page.locator('body').evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: `.local/qa/prize-images-${width}.png`, fullPage: true });
  }
});
