import { test, expect, type Page } from '@playwright/test';
import { config } from 'dotenv';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { captureWheelNames, expectWheelName } from './wheelAssertions';
config({ quiet: true });
const code = `presentation-${Date.now()}`,
  winnerName = 'María Isabel De la Cruz';
let eventId = '',
  prizeId = '',
  participantId = '';
async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Email address').fill(process.env.SEED_ADMIN_EMAIL!);
  await page.getByLabel('Password', { exact: true }).fill(process.env.SEED_ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in to workspace' }).click();
  await expect(page).toHaveURL(/\/admin$/);
}
async function api(page: Page, path: string, body: object = {}, method = 'POST') {
  const csrf = (await (await page.request.get('/api/auth/csrf')).json()).csrfToken;
  return page.request.fetch(`/api${path}`, {
    method,
    data: body,
    headers: { 'X-CSRF-Token': csrf },
  });
}
async function startDraw(page: Page) {
  const response = await api(page, `/raffle/${eventId}/draw`, { prizeId, requestId: randomUUID() });
  expect(response.status()).toBe(201);
  return (await response.json()).draw as { id: string };
}
async function reveal(page: Page, id: string) {
  await expect
    .poll(
      async () => {
        const response = await page.request.get(`/api/raffle/${eventId}/state`);
        const data = await response.json();
        return data.draw?.id === id ? data.draw.status : 'missing';
      },
      { timeout: 12000 },
    )
    .toBe('revealed');
}
async function fits(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await expect(page.locator('.projector-stage')).toBeVisible();
  expect(await page.locator('body').evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(width);
  if (width > 760) {
    expect(await page.locator('body').evaluate((el) => el.scrollHeight)).toBeLessThanOrEqual(
      height,
    );
    for (const selector of [
      '.projector-header',
      '.projector-footer',
      '.projector-story',
      '.projector-pool-count',
    ]) {
      const bounds = await page.locator(selector).boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(height - 12);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width - 12);
    }
  }
}
test.describe.serial('Phase 4 projector rehearsal', () => {
  test('waiting screen fits projector sizes and exposes no directory or business controls', async ({
    page,
    browser,
  }) => {
    await login(page);
    const created = await api(page, '/events', {
      code,
      name: 'A Christmas to Remember — Together Under One Sky',
      startsAt: '2026-12-18T18:00:00+08:00',
      venue: 'The Grand Ballroom',
      description: 'An evening together',
      theme: 'christmas',
      presentOnly: false,
      spinDurationMs: 5000,
    });
    expect(created.status()).toBe(201);
    eventId = (await created.json()).event.id;
    expect((await api(page, `/events/${eventId}/status`, { status: 'active' })).status()).toBe(200);
    const participant = await api(page, '/participants', {
      eventId,
      firstName: 'María Isabel',
      lastName: 'De la Cruz',
      department: 'People & Culture',
    });
    expect(participant.status()).toBe(201);
    participantId = (await participant.json()).id;
    const prize = await api(page, '/prizes', {
      eventId,
      name: 'A very merry weekend away',
      description: 'A Christmas surprise',
      category: 'Grand Prize',
      quantity: 5,
      drawOrder: 1,
      allowPreviousWinners: true,
    });
    expect(prize.status()).toBe(201);
    prizeId = (await prize.json()).prize.id;
    const image = await sharp({
        create: { width: 100, height: 100, channels: 3, background: '#c9a45c' },
      })
        .png()
        .toBuffer(),
      csrf = (await (await page.request.get('/api/auth/csrf')).json()).csrfToken;
    expect(
      (
        await page.request.post(`/api/prizes/${prizeId}/image?eventId=${eventId}`, {
          headers: { 'X-CSRF-Token': csrf },
          multipart: { file: { name: 'gift.png', mimeType: 'image/png', buffer: image } },
        })
      ).status(),
    ).toBe(204);
    const display = await browser.newPage();
    try {
      await display.goto(`${new URL(page.url()).origin}/display/${code}`);
      await expect(display.locator('.presentation-screen')).toHaveAttribute(
        'data-phase',
        'waiting',
      );
      await expect(
        display.getByRole('heading', { name: 'A very merry weekend away' }),
      ).toBeVisible();
      await expect(display.locator('.projector-pool-count strong')).toHaveText('1');
      await expect(display.getByRole('button')).toHaveCount(0);
      await expect(display.getByRole('table')).toHaveCount(0);
      await expect(display.getByRole('heading', { name: winnerName, exact: true })).toHaveCount(0);
      for (const [width, height] of [
        [1920, 1080],
        [1280, 720],
        [1024, 768],
        [3840, 2160],
        [390, 844],
      ] as const) {
        await fits(display, width, height);
        if (width === 1920 || width === 1280)
          await display.screenshot({
            path: `.local/qa/phase4-waiting-${width}.png`,
            fullPage: true,
          });
      }
    } finally {
      await display.close();
    }
  });
  test('screen setup is local, keyboard accessible, persists preferences and respects reduced motion', async ({
    page,
  }) => {
    const mutations: string[] = [];
    page.on('request', (request) => {
      if (request.method() !== 'GET' && new URL(request.url()).pathname.startsWith('/api/'))
        mutations.push(request.url());
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/display/${code}?setup=1`);
    const dialog = page.getByRole('dialog', { name: 'Set up this screen' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Confetti on a new winner reveal')).toBeDisabled();
    await expect(page.locator('.presentation-screen')).toHaveAttribute('data-motion', 'reduced');
    await expect(page.locator('.presentation-effects')).toHaveAttribute('data-effect', 'reduced');
    await dialog.getByLabel('Sound volume').fill('20');
    await dialog.getByRole('button', { name: 'Enable sound on this screen' }).click();
    await expect(page.locator('.presentation-screen')).toHaveAttribute('data-sound', 'on');
    await dialog.getByRole('button', { name: 'Test reveal chime' }).click();
    await dialog.getByRole('button', { name: 'Toggle fullscreen' }).click();
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
    await dialog.getByRole('button', { name: 'Toggle fullscreen' }).click();
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
    await dialog.getByRole('button', { name: 'Start presentation' }).click();
    await expect(dialog).not.toBeVisible();
    expect(new URL(page.url()).search).toBe('');
    await page.reload();
    await expect(page.locator('.presentation-screen')).toHaveAttribute('data-sound', 'off');
    await expect(page.getByText('Sound needs activation · press M', { exact: true })).toBeVisible();
    await page.keyboard.press('s');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Sound volume')).toHaveValue('20');
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    expect(mutations).toEqual([]);
  });
  test('offline spin never reveals locally; late reconnect restores the result without replaying celebration', async ({
    page,
    browser,
  }) => {
    await login(page);
    const display = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await captureWheelNames(display);
    try {
      await display.goto(`${new URL(page.url()).origin}/display/${code}`);
      await expect(display.locator('.projector-stage')).toHaveAttribute('data-phase', 'waiting');
      await expectWheelName(display, winnerName);
      const draw = await startDraw(page);
      await expect(display.locator('.projector-stage')).toHaveAttribute('data-phase', 'spinning');
      await expect(display.locator('.projector-story')).toBeHidden();
      await expect(display.locator('.projector-pool-count')).toBeHidden();
      await display.context().setOffline(true);
      await expect(display.locator('.projector-recovery')).toBeVisible();
      await reveal(page, draw.id);
      await expect(display.getByRole('heading', { name: winnerName, exact: true })).toHaveCount(0);
      await expect(display.locator('.projector-stage')).toHaveAttribute('data-phase', 'spinning');
      for (const [width, height] of [
        [1920, 1080],
        [1280, 720],
        [1024, 768],
        [390, 844],
      ] as const) {
        await display.setViewportSize({ width, height });
        await expect
          .poll(async () => {
            const stage = (await display.locator('.projector-stage').boundingBox())!,
              wheel = (await display.locator('.projector-wheel-camera').boundingBox())!;
            const framed =
              Math.abs(wheel.x + wheel.width / 2 - stage.x - stage.width / 2) < 2 &&
              Math.abs(wheel.y - stage.y - stage.height * 0.025) < 2 &&
              wheel.width > stage.width &&
              wheel.height > stage.height * 3;
            return framed ? 'framed' : JSON.stringify({ width, height, stage, wheel });
          })
          .toBe('framed');
        await expect(display.locator('.projector-story')).toBeHidden();
        await expect(display.locator('.projector-pool-count')).toBeHidden();
        expect(await display.locator('body').evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(
          width,
        );
        await display.screenshot({ path: `.local/qa/projector-spin-${width}.png`, fullPage: true });
      }
      await display.setViewportSize({ width: 1920, height: 1080 });
      // A recovery after eight seconds must not replay an old reveal celebration.
      await expect
        .poll(
          async () => {
            const state = await (await page.request.get(`/api/raffle/${eventId}/state`)).json();
            return Date.parse(state.serverTime) - Date.parse(state.draw.revealAt);
          },
          { timeout: 12000 },
        )
        .toBeGreaterThan(8100);
      await display.context().setOffline(false);
      await expect(display.getByRole('heading', { name: winnerName, exact: true })).toBeVisible({
        timeout: 10000,
      });
      await expect(display.locator('.projector-stage')).toHaveAttribute('data-phase', 'revealed');
      await expect(display.locator('.projector-story')).toBeVisible();
      await expect(display.locator('.projector-pool-count')).toBeVisible();
      expect(await display.locator('.presentation-effects').getAttribute('data-bursts')).toBeNull();
      await display.screenshot({ path: '.local/qa/phase4-revealed.png', fullPage: true });
      expect((await api(page, `/raffle/${eventId}/draws/${draw.id}/confirm`)).status()).toBe(200);
      await expect(display.locator('.projector-stage')).toHaveAttribute('data-phase', 'confirmed');
      expect((await api(page, `/raffle/${eventId}/draws/${draw.id}/claim`)).status()).toBe(200);
      await expect(display.locator('.projector-stage')).toHaveAttribute('data-phase', 'claimed');
      expect(await display.locator('.presentation-effects').getAttribute('data-bursts')).toBeNull();
      await display.reload();
      await expect(display.getByRole('heading', { name: winnerName, exact: true })).toBeVisible();
      expect(await display.locator('.presentation-effects').getAttribute('data-bursts')).toBeNull();
      await expect(display.getByRole('button')).toHaveCount(0);
      const state = await (await page.request.get(`/api/raffle/${eventId}/state`)).json();
      expect(state.draw.id).toBe(draw.id);
      await display.screenshot({ path: '.local/qa/phase4-claimed.png', fullPage: true });
    } finally {
      await display.context().setOffline(false);
      await display.close();
    }
  });
  test('gesture-enabled wheel ticks slow down, stop at landing and play one reveal chime', async ({
    page,
    browser,
  }) => {
    await login(page);
    const display = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    await display.addInitScript(() => {
      const original = window.AudioContext.prototype.createOscillator;
      window.AudioContext.prototype.createOscillator = function () {
        const oscillator = original.call(this),
          start = oscillator.start.bind(oscillator);
        oscillator.start = (...args: Parameters<OscillatorNode['start']>) => {
          const data = document.documentElement.dataset;
          data.audioStarts = String(Number(data.audioStarts ?? 0) + 1);
          if (oscillator.type === 'triangle') {
            const motion = document.querySelector<HTMLCanvasElement>('.wheel-face')?.dataset.motion;
            if (motion === 'spinning') {
              data.fastestSpinTick = String(
                Math.max(Number(data.fastestSpinTick ?? 0), oscillator.frequency.value),
              );
            } else if (motion === 'settling') {
              data.lowestSettlingTick = String(
                Math.min(Number(data.lowestSettlingTick ?? Infinity), oscillator.frequency.value),
              );
            } else {
              data.tickOutsideSpin = 'true';
            }
          }
          start(...args);
        };
        return oscillator;
      };
    });
    try {
      await display.goto(`${new URL(page.url()).origin}/display/${code}?setup=1`);
      const dialog = display.getByRole('dialog');
      await dialog.getByRole('button', { name: 'Enable sound on this screen' }).click();
      await dialog.getByRole('button', { name: 'Start presentation' }).click();
      await expect(display.locator('.presentation-screen')).toHaveAttribute('data-sound', 'on');
      const draw = await startDraw(page);
      await expect(display.locator('.projector-stage')).toHaveAttribute('data-phase', 'spinning');
      await expect
        .poll(() => display.locator('html').getAttribute('data-audio-starts'))
        .not.toBeNull();
      await reveal(page, draw.id);
      await expect(display.locator('.projector-stage')).toHaveAttribute('data-phase', 'revealed');
      await expect(display.locator('.presentation-effects')).toHaveAttribute('data-bursts', '1');
      const starts = Number(await display.locator('html').getAttribute('data-audio-starts'));
      expect(starts).toBeGreaterThan(4);
      const html = display.locator('html');
      const spinPitch = Number(await html.getAttribute('data-fastest-spin-tick'));
      const settlePitch = await html.getAttribute('data-lowest-settling-tick');
      expect(settlePitch).not.toBeNull();
      expect(Number(settlePitch)).toBeLessThan(spinPitch - 300);
      expect(await html.getAttribute('data-tick-outside-spin')).toBeNull();
      await expect
        .poll(() => display.locator('.presentation-effects').getAttribute('data-effect'), {
          timeout: 7000,
        })
        .toBe('ambient');
      expect(Number(await display.locator('html').getAttribute('data-audio-starts'))).toBe(starts);
      await display.keyboard.press('m');
      await expect(display.locator('.presentation-screen')).toHaveAttribute('data-sound', 'off');
      expect((await api(page, `/raffle/${eventId}/draws/${draw.id}/confirm`)).status()).toBe(200);
      expect((await api(page, `/raffle/${eventId}/draws/${draw.id}/claim`)).status()).toBe(200);
    } finally {
      await display.close();
    }
  });
  test('long winner names fit 16:9 and 4:3, and reduced motion keeps the wheel static while spinning', async ({
    page,
    browser,
  }) => {
    await login(page);
    const row = (await (await page.request.get(`/api/participants?eventId=${eventId}`)).json())
        .items[0],
      longName = ['Alexandria'.repeat(10), 'Christiana'.repeat(10), 'Montgomery'.repeat(10)].join(
        ' ',
      );
    expect(
      (
        await api(
          page,
          `/participants/${participantId}`,
          {
            ...row,
            eventId,
            position: row.position ?? '',
            department: row.department ?? '',
            firstName: 'Alexandria'.repeat(10),
            middleName: 'Christiana'.repeat(10),
            lastName: 'Montgomery'.repeat(10),
          },
          'PUT',
        )
      ).status(),
    ).toBe(204);
    const display = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await display.emulateMedia({ reducedMotion: 'reduce' });
    try {
      await display.goto(`${new URL(page.url()).origin}/display/${code}`);
      await expect(display.locator('.presentation-screen')).toHaveAttribute(
        'data-motion',
        'reduced',
      );
      const draw = await startDraw(page);
      await expect(display.locator('.projector-stage')).toHaveAttribute('data-phase', 'spinning');
      const canvas = display.locator('.wheel-face'),
        before = await canvas.evaluate((el) => (el as HTMLElement).style.transform);
      await expect
        .poll(async () => {
          const state = await (await page.request.get(`/api/raffle/${eventId}/state`)).json();
          return Date.parse(state.serverTime) - Date.parse(state.draw.startsAt);
        })
        .toBeGreaterThan(1000);
      // Raster resolution can change as the projector camera resizes; reduced motion
      // must preserve the wheel's actual orientation throughout the pending spin.
      expect(before).toBe('rotate(0rad)');
      expect(await canvas.evaluate((el) => (el as HTMLElement).style.transform)).toBe(before);
      await reveal(page, draw.id);
      await expect(display.getByRole('heading', { name: longName, exact: true })).toBeVisible();
      expect(await display.locator('.presentation-effects').getAttribute('data-bursts')).toBeNull();
      for (const [width, height] of [
        [1920, 1080],
        [1280, 720],
        [1024, 768],
      ] as const) {
        await fits(display, width, height);
        const bounds = await display
          .getByRole('heading', { name: longName, exact: true })
          .boundingBox();
        expect(bounds!.y + bounds!.height).toBeLessThan(height - 35);
      }
      await display.screenshot({ path: '.local/qa/phase4-long-name.png', fullPage: true });
      expect((await api(page, `/raffle/${eventId}/draws/${draw.id}/confirm`)).status()).toBe(200);
      expect((await api(page, `/raffle/${eventId}/draws/${draw.id}/claim`)).status()).toBe(200);
    } finally {
      await display.close();
    }
  });
  test('arrivals during spinning and reveal show a private-safe toast and enter future draws only', async ({
    page,
    browser,
  }) => {
    await login(page);
    const current = (await (await page.request.get('/api/events')).json()).items.find(
      (item: { id: string }) => item.id === eventId,
    );
    expect(
      (
        await api(
          page,
          `/events/${eventId}`,
          { ...current, registrationOpen: true, selfServiceEnabled: true },
          'PUT',
        )
      ).status(),
    ).toBe(200);
    const display = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    try {
      await display.goto(`${new URL(page.url()).origin}/display/${code}`);
      await expect(display.locator('.projector-stage')).toBeVisible();
      const toast = display.locator('.projector-attendance-toast');
      await expect(toast).toHaveCount(0);
      const draw = await startDraw(page);
      await expect(display.locator('.projector-stage')).toHaveAttribute('data-phase', 'spinning');
      const frozen = (await (await display.request.get(`/api/public/events/${code}/raffle`)).json())
          .draw,
        csrf = (await (await page.request.get('/api/auth/csrf')).json()).csrfToken,
        adminRegistration = {
          requestId: randomUUID(),
          name: 'Late Admin Guest',
          department: 'People & Culture',
        };
      expect(
        (
          await page.request.post(`/api/attendance/${eventId}/register`, {
            headers: { 'X-CSRF-Token': csrf },
            multipart: adminRegistration,
          })
        ).status(),
      ).toBe(201);
      await expect(toast.getByText('A guest just checked in', { exact: true })).toBeVisible();
      const publicCsrf = (await (await display.request.get('/api/auth/csrf')).json()).csrfToken,
        photo = await sharp({
          create: { width: 40, height: 40, channels: 3, background: '#d4b479' },
        })
          .jpeg()
          .toBuffer();
      expect(
        (
          await display.request.post(`/api/public/attendance/${code}/register`, {
            headers: { 'X-CSRF-Token': publicCsrf },
            multipart: {
              requestId: randomUUID(),
              name: 'Late Self Guest',
              department: 'People & Culture',
              photo: { name: 'selfie.jpg', mimeType: 'image/jpeg', buffer: photo },
            },
          })
        ).status(),
      ).toBe(201);
      await expect(toast.getByText('2 guests just checked in', { exact: true })).toBeVisible();
      await expect(toast).not.toContainText('Late Admin Guest');
      await expect(toast).not.toContainText('Late Self Guest');
      const saved = (await (await display.request.get(`/api/public/events/${code}/raffle`)).json())
        .draw;
      expect(saved.id).toBe(draw.id);
      expect(saved.poolSize).toBe(frozen.poolSize);
      expect(saved.wheelNames).toEqual(frozen.wheelNames);
      expect(saved.targetSegment).toBe(frozen.targetSegment);
      expect(
        (
          await page.request.post(`/api/attendance/${eventId}/register`, {
            headers: { 'X-CSRF-Token': csrf },
            multipart: adminRegistration,
          })
        ).status(),
      ).toBe(200);
      await expect(toast.getByText('2 guests just checked in', { exact: true })).toBeVisible();
      await display.screenshot({
        path: '.local/qa/projector-attendance-toast.png',
        fullPage: true,
      });
      await expect(toast).toHaveCount(0, { timeout: 7000 });
      await reveal(page, draw.id);
      await expect(display.locator('.projector-stage')).toHaveAttribute('data-phase', 'revealed');
      await display.emulateMedia({ reducedMotion: 'reduce' });
      const revealedDraw = (
        await (await display.request.get(`/api/public/events/${code}/raffle`)).json()
      ).draw;
      await display.setViewportSize({ width: 390, height: 844 });
      expect(
        (
          await page.request.post(`/api/attendance/${eventId}/register`, {
            headers: { 'X-CSRF-Token': csrf },
            multipart: {
              requestId: randomUUID(),
              name: 'After Reveal Guest',
              department: 'People & Culture',
            },
          })
        ).status(),
      ).toBe(201);
      await expect(toast).toBeVisible();
      await expect(toast).toHaveCSS('animation-name', 'none');
      const toastBounds = (await toast.boundingBox())!;
      expect(toastBounds.x).toBeGreaterThanOrEqual(16);
      expect(toastBounds.x + toastBounds.width).toBeLessThanOrEqual(374);
      await display.screenshot({
        path: '.local/qa/projector-attendance-toast-mobile.png',
        fullPage: true,
      });
      const stillFrozen = (
        await (await display.request.get(`/api/public/events/${code}/raffle`)).json()
      ).draw;
      expect(stillFrozen.wheelNames).toEqual(frozen.wheelNames);
      expect(stillFrozen.winner).toEqual(revealedDraw.winner);
      expect((await api(page, `/raffle/${eventId}/draws/${draw.id}/confirm`)).status()).toBe(200);
      const pool = (
        await (await page.request.get(`/api/raffle/${eventId}/pool?prizeId=${prizeId}`)).json()
      ).items;
      for (const name of ['Late Admin Guest', 'Late Self Guest', 'After Reveal Guest'])
        expect(pool.some((entry: { name: string }) => entry.name === name)).toBe(true);
      await display.reload();
      await expect(display.locator('.projector-stage')).toBeVisible();
      await expect(toast).toHaveCount(0);
    } finally {
      await display.close();
    }
  });
  test('unavailable events and blocked browser storage recover without administrative controls', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('Storage unavailable', 'SecurityError');
        },
      });
      Object.defineProperty(window, 'sessionStorage', {
        get() {
          throw new DOMException('Storage unavailable', 'SecurityError');
        },
      });
    });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`/display/${code}?setup=1`);
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Reduce motion on this screen').check();
    await dialog.getByRole('button', { name: 'Start presentation' }).click();
    await expect(page.locator('.presentation-screen')).toHaveAttribute('data-motion', 'reduced');
    await page.goto('/display/missing-event');
    await expect(page.getByRole('heading', { name: 'This event is unavailable.' })).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
