import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { config } from 'dotenv';
config({ quiet: true });

test('registered attendees vote by employee name from mobile and Best Dancer is explicitly revealed on the projector', async ({
  page,
  browser,
}) => {
  test.setTimeout(90000);
  await page.goto('/login');
  await page.getByLabel('Email address').fill(process.env.SEED_ADMIN_EMAIL!);
  await page.getByLabel('Password', { exact: true }).fill(process.env.SEED_ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in to workspace' }).click();
  await expect(page).toHaveURL(/\/admin$/);
  const csrf = (await (await page.request.get('/api/auth/csrf')).json()).csrfToken;
  const headers = { 'X-CSRF-Token': csrf },
    code = `audience-${Date.now()}`;
  const created = await page.request.post('/api/events', {
    headers,
    data: {
      code,
      name: 'Dance Audience Night',
      startsAt: '2027-03-10T18:00:00+08:00',
      venue: '',
      description: '',
      registrationOpen: true,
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
  const activeEvent = (await (await page.request.get('/api/events')).json()).items.find(
    (item: { id: string }) => item.id === eventId,
  );
  expect(
    (
      await page.request.put(`/api/events/${eventId}`, {
        headers,
        data: {
          code,
          name: 'Dance Audience Night',
          startsAt: '2027-03-10T18:00:00+08:00',
          venue: '',
          description: '',
          registrationOpen: true,
          version: activeEvent.version,
        },
      })
    ).status(),
  ).toBe(200);
  expect(
    (
      await page.request.post(`/api/judging/${eventId}`, {
        headers,
        data: {
          title: 'Dance Audience Night',
          contestants: ['Rhythm Collective', 'The Motion Crew', 'Step Society'],
          judges: ['Alex Santos'],
          criteria: [{ name: 'Performance', weight: 100 }],
        },
      })
    ).status(),
  ).toBe(201);
  const portrait = await sharp({
    create: { width: 64, height: 64, channels: 3, background: 'orange' },
  })
    .png()
    .toBuffer();
  for (const name of [
    'Audience Guest One',
    'Audience Guest Two',
    'Audience Star',
    'Audience Favorite',
  ])
    expect(
      (
        await page.request.post(`/api/attendance/${eventId}/register`, {
          headers,
          multipart: {
            name,
            department: 'Guests',
            requestId: randomUUID(),
            ...(name === 'Audience Star'
              ? { photo: { name: 'portrait.png', mimeType: 'image/png', buffer: portrait } }
              : {}),
          },
        })
      ).status(),
    ).toBe(201);
  await page.goto('/admin/judging');
  const openVoting = page.getByRole('button', { name: 'Open audience voting', exact: true });
  await expect(openVoting).toBeDisabled();
  for (const name of ['Audience Star', 'Audience Favorite']) {
    await page.getByLabel('Find a participant', { exact: true }).fill(name);
    await page
      .getByRole('list', { name: 'Matching participants' })
      .getByRole('button', { name: new RegExp(name) })
      .click();
    await page.getByRole('button', { name: 'Add nominee', exact: true }).click();
    await expect(page.getByRole('button', { name: `Remove ${name}`, exact: true })).toBeVisible();
  }
  await expect(openVoting).toBeEnabled();
  await expect(page.getByRole('link', { name: 'Voting display', exact: true })).toHaveAttribute(
    'href',
    '/display/judging',
  );
  const display = await browser.newPage({
    viewport: { width: 1600, height: 1000 },
    reducedMotion: 'reduce',
  });
  const phoneOptions = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
  const voter = await browser.newPage(phoneOptions);
  const second = await browser.newPage(phoneOptions);
  const shared = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const judgeContext = await browser.newContext();
  try {
    const origin = new URL(page.url()).origin;
    await display.goto(`${origin}/display/judging`);
    await expect(
      display.getByRole('heading', { name: 'Dance Audience Night Winners' }),
    ).toBeVisible();
    const qr = display.getByRole('img', { name: 'Audience voting QR code', exact: true });
    await expect(qr).toHaveCount(0);
    await openVoting.click();
    await expect(page.getByText('Voting is open', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Vote for Best Dancer', exact: true }).click();
    const votingDialog = page.getByRole('dialog', { name: 'Vote for Best Dancer' });
    await expect(votingDialog.getByRole('img', { name: 'Audience voting QR code' })).toBeVisible();
    const [ballot] = await Promise.all([
      page.waitForEvent('popup'),
      votingDialog.getByRole('link', { name: 'Open audience voting page' }).click(),
    ]);
    await expect(ballot).toHaveURL(`${origin}/vote/${code}`);
    await expect(ballot.getByLabel('Employee Name', { exact: true })).toBeVisible();
    await ballot.close();
    await votingDialog.getByRole('button', { name: 'Close dialog' }).click();
    await expect(qr).toBeVisible();
    await expect(display.getByRole('link', { name: 'Open audience voting page' })).toHaveAttribute(
      'href',
      `${origin}/vote/${code}`,
    );
    for (const [index, phone] of [voter, second].entries()) {
      await phone.goto(index === 0 ? `${origin}/vote` : `${origin}/vote/${code}`);
      const employee = index === 0 ? 'Audience Guest One' : 'Audience Guest Two';
      const search = phone.getByLabel('Employee Name', { exact: true });
      const star = phone.getByRole('radio', { name: 'Audience Star', exact: true });
      const image = phone.locator('.audience-photo-choice img');
      await image.tap();
      await expect(star).toBeChecked();
      await expect(phone.getByRole('button', { name: 'Submit vote', exact: true })).toBeDisabled();
      const before = (await star.boundingBox())!;
      await search.fill('Audience Guest');
      const dropdown = phone.getByRole('list', { name: 'Matching employee names' });
      await expect(dropdown).toBeVisible();
      const input = (await search.boundingBox())!;
      const suggestions = (await dropdown.boundingBox())!;
      expect(suggestions.y).toBeCloseTo(input.y + input.height, 0);
      expect(suggestions.width).toBeCloseTo(input.width, 0);
      expect((await star.boundingBox())!.y).toBeCloseTo(before.y, 0);
      const suggestion = phone.getByRole('button', { name: employee, exact: true });
      await search.blur();
      await expect(suggestion).toBeVisible();
      await suggestion.tap();
      await expect(search).toHaveValue(employee);
      await expect(dropdown).toBeHidden();
      await expect(
        phone.getByRole('radio', { name: 'Audience Favorite', exact: true }),
      ).toBeVisible();
      await expect(image).toHaveCount(1);
      await expect
        .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
        .toBeGreaterThan(0);
      expect((await image.boundingBox())!.height).toBeGreaterThan(120);
      if (index === 0) {
        await phone.screenshot({ path: '.local/qa/audience-voting-phone.png', fullPage: true });
        expect(
          await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        ).toBe(true);
      }
      await phone.getByRole('button', { name: 'Submit vote', exact: true }).click();
      await expect(
        phone.getByRole('heading', { name: 'Your vote is recorded', exact: true }),
      ).toBeVisible();
      await phone.reload();
      await expect(
        phone.getByRole('heading', { name: 'Your vote is recorded', exact: true }),
      ).toBeVisible();
    }
    await shared.goto(`${origin}/vote/${code}`);
    await expect(shared.getByLabel('Employee Name', { exact: true })).toHaveValue('');
    await shared.getByLabel('Employee Name', { exact: true }).fill('Audience Guest One');
    await shared.getByRole('button', { name: 'Audience Guest One', exact: true }).click();
    await expect(shared.getByRole('alert')).toContainText('already recorded');
    await shared.getByRole('radio', { name: 'Audience Favorite', exact: true }).check();
    await expect(shared.getByRole('button', { name: 'Submit vote', exact: true })).toBeDisabled();
    await shared.getByLabel('Employee Name', { exact: true }).fill('');
    await expect(shared.getByRole('alert')).toHaveCount(0);
    await page.goto('/admin/judging');
    await expect(page.getByText('2 votes recorded', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Close audience voting', exact: true }).click();
    await expect(page.getByText('Voting closed', { exact: true })).toBeVisible();
    await expect(qr).toHaveCount(0);
    const hidden = await (await page.request.get(`/api/public/judging/display/${code}`)).json();
    expect(hidden.audience.winners).toEqual([]);
    await expect(display.getByText('Audience Star', { exact: true })).toHaveCount(0);
    const state = await (await page.request.get(`/api/judging/${eventId}`)).json();
    const invite = await page.request.post(
      `/api/judging/${eventId}/judges/${state.judges[0].id}/invite`,
      { headers },
    );
    expect(invite.status()).toBe(200);
    const judgeCsrf = (await (await judgeContext.request.get(`${origin}/api/auth/csrf`)).json())
      .csrfToken;
    const judgeHeaders = { 'X-CSRF-Token': judgeCsrf };
    expect(
      (
        await judgeContext.request.post(`${origin}/api/public/judging/exchange`, {
          headers: judgeHeaders,
          data: { token: (await invite.json()).token },
        })
      ).status(),
    ).toBe(200);
    expect((await page.request.post(`/api/judging/${eventId}/open`, { headers })).status()).toBe(
      200,
    );
    for (let contestant = 0; contestant < 3; contestant++)
      expect(
        (
          await judgeContext.request.post(`${origin}/api/public/judging/score`, {
            headers: judgeHeaders,
            data: { contestant, scores: [10 - contestant] },
          })
        ).status(),
      ).toBe(200);
    expect((await page.request.post(`/api/judging/${eventId}/close`, { headers })).status()).toBe(
      200,
    );
    await page.reload();
    await page.getByRole('button', { name: 'Tease Best Dancer', exact: true }).click();
    await expect(display.locator('.judging-reveal-place')).toContainText('Best Dancer');
    await expect(display.locator('.judging-reveal-suspense')).toBeVisible();
    await expect(display.getByText('Audience Star', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Reveal Best Dancer', exact: true }).click();
    await expect(
      display.getByRole('heading', { name: 'Audience Star', exact: true }),
    ).toBeVisible();
    await expect(display.getByText('2 audience votes', { exact: true })).toBeVisible();
    await expect(display.locator('.judging-reveal-confetti')).toHaveCount(0);
    await display.screenshot({ path: '.local/qa/audience-voting-projector.png', fullPage: true });
    await page.screenshot({ path: '.local/qa/audience-voting-admin.png', fullPage: true });
    await display.reload();
    await expect(
      display.getByRole('heading', { name: 'Audience Star', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Show full results', exact: true }).click();
    await expect(display.locator('.judging-audience-winners')).toHaveCount(0);
    await expect(display.locator('.judging-rankings .champion')).toContainText('Rhythm Collective');
  } finally {
    await Promise.all([
      display.close(),
      voter.close(),
      second.close(),
      shared.close(),
      judgeContext.close(),
    ]);
  }
});
