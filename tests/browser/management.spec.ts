import { test, expect, type Page } from '@playwright/test';
import { config } from 'dotenv';
import sharp from 'sharp';
config({ quiet: true });
const code = `browser-event-${Date.now()}`;
let eventId = '';
async function login(page: Page, staff = false) {
  await page.goto('/login');
  await page
    .getByLabel('Email address')
    .fill(process.env[staff ? 'SEED_STAFF_EMAIL' : 'SEED_ADMIN_EMAIL']!);
  await page
    .getByLabel('Password', { exact: true })
    .fill(process.env[staff ? 'SEED_STAFF_PASSWORD' : 'SEED_ADMIN_PASSWORD']!);
  await page.getByRole('button', { name: 'Sign in to workspace' }).click();
  await expect(page).toHaveURL(staff ? /\/station$/ : /\/admin$/);
}
async function api(page: Page, path: string, body?: unknown, method = 'POST') {
  const token = await page.request.get('/api/auth/csrf');
  const csrf = (await token.json()).csrfToken;
  return await page.request.fetch(`/api${path}`, {
    method,
    data: body,
    headers: { 'X-CSRF-Token': csrf },
  });
}
test.describe.serial('Phase 2 event day workflow', () => {
  test('create, activate and configure an event through the admin UI', async ({ page }) => {
    await login(page);
    await page.getByRole('link', { name: 'Events', exact: true }).click();
    await page.getByRole('button', { name: 'Create event' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Event name').fill('Browser celebration');
    await dialog.getByLabel('Event code').fill(code);
    await dialog.getByLabel('Date and time (Asia/Manila)').fill('2027-01-10T18:00');
    await dialog.getByLabel('Venue', { exact: true }).fill('Garden hall');
    await dialog.getByRole('combobox', { name: 'Theme', exact: true }).selectOption('classic');
    await dialog.getByRole('button', { name: 'Save event' }).click();
    await expect(dialog).not.toBeVisible();
    const card = page
      .locator('.event-card')
      .filter({ has: page.getByRole('heading', { name: 'Browser celebration', exact: true }) });
    await card.getByRole('button', { name: 'Activate', exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Activate event', exact: true })
      .click();
    await expect(card.getByText('active', { exact: true })).toBeVisible();
    await card.getByRole('button', { name: 'Edit event', exact: true }).click();
    await page.getByRole('dialog').getByLabel('Open attendance registration').check();
    await page.getByRole('dialog').getByLabel('Enable self-registration').check();
    await page.getByRole('dialog').getByRole('button', { name: 'Save event' }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await expect(card.getByText('Registration open · Self-service enabled')).toBeVisible();
    const events = await page.request.get('/api/events');
    eventId = (await events.json()).items.find((e: { code: string }) => e.code === code).id;
    await page.screenshot({ path: '.local/qa/phase2-events.png', fullPage: true });
  });
  test('admin registers attendance directly without a participants step', async ({ page }) => {
    await login(page);
    await expect(page.getByRole('link', { name: 'Participants', exact: true })).toHaveCount(0);
    await page.getByRole('link', { name: 'Attendance', exact: true }).click();
    await page.getByRole('button', { name: 'Register attendance', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Register attendance' });
    await dialog.getByLabel('Name', { exact: true }).fill('Admin Registered Guest');
    await dialog.getByLabel('Department', { exact: true }).fill('QA Team');
    await dialog.getByRole('button', { name: 'Save attendance' }).click();
    await expect(dialog).not.toBeVisible();
    const row = page
      .getByRole('row')
      .filter({ has: page.getByRole('cell', { name: 'Admin Registered Guest', exact: true }) });
    await expect(row.getByText('Present', { exact: true })).toBeVisible();
    await expect(row.getByText('Event team', { exact: true })).toBeVisible();
    await expect(page.getByText('1 attendance records', { exact: true })).toBeVisible();
    await page.goto('/admin/participants');
    await expect(page).toHaveURL(/\/admin\/attendance$/);
  });
  test('mobile roster check-in reuses an imported employee and updates private attendance live', async ({
    page,
    browser,
  }) => {
    await login(page);
    await page.goto('/admin/attendance');
    await page.getByRole('button', { name: 'Import roster' }).click();
    const importer = page.getByRole('dialog', { name: 'Import participants' });
    await importer.getByLabel('CSV or XLSX file').setInputFiles({
      name: 'roster.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        'group,last_name,first_name,department\nGroup 4,Guest,Self Registered,QA Team\n',
      ),
    });
    await importer.getByRole('button', { name: 'Read file' }).click();
    await importer.getByRole('button', { name: 'Preview import' }).click();
    await expect(importer.getByRole('cell', { name: 'Group 4', exact: true })).toBeVisible();
    await importer.getByRole('button', { name: 'Import 1 valid rows' }).click();
    await expect(importer).toBeHidden();
    await expect(
      page.getByRole('cell', { name: 'Self Registered Guest', exact: true }),
    ).toHaveCount(0);
    const guest = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    try {
      await guest.addInitScript(() => {
        navigator.mediaDevices.getUserMedia = async () => {
          const canvas = document.createElement('canvas');
          const stream = canvas.captureStream();
          const context = canvas.getContext('2d')!;
          context.fillStyle = '#c9a45c';
          context.fillRect(0, 0, canvas.width, canvas.height);
          return stream;
        };
      });
      await guest.goto(`${new URL(page.url()).origin}/attendance/${code}`);
      const name = guest.getByLabel('Name', { exact: true });
      await name.fill('registered g');
      const match = guest
        .getByRole('list', { name: 'Matching roster names' })
        .getByRole('button', { name: /Self Registered Guest/ });
      await expect(match).toBeVisible();
      await name.blur();
      await match.tap();
      await expect(name).toHaveValue('Self Registered Guest');
      await expect(guest.getByLabel('Department', { exact: true })).toHaveValue('QA Team');
      await guest.getByRole('button', { name: 'Register and check in' }).click();
      await expect(guest.getByRole('alert')).toHaveText(
        'Take a selfie or choose a photo to register.',
      );
      await guest.getByRole('button', { name: 'Take a selfie', exact: true }).tap();
      const camera = guest.getByLabel('Selfie camera preview');
      const capture = guest.getByRole('button', { name: 'Capture photo' });
      await expect(camera).toHaveAttribute('playsinline', '');
      await expect(capture).toBeEnabled();
      const track = await camera.evaluateHandle(
        (video: HTMLVideoElement) => (video.srcObject as MediaStream).getVideoTracks()[0],
      );
      await capture.tap();
      await expect(guest.getByAltText('Your registration photo preview')).toBeVisible();
      expect(await track.evaluate((source) => source?.readyState)).toBe('ended');
      await guest.getByRole('button', { name: 'Remove photo' }).tap();
      const image = await sharp({
        create: { width: 1024, height: 1024, channels: 3, background: '#c9a45c' },
      })
        .png({ compressionLevel: 0 })
        .toBuffer();
      expect(image.length).toBeGreaterThan(2 * 1024 * 1024);
      await guest
        .getByLabel('Choose registration photo')
        .setInputFiles({ name: 'selfie.png', mimeType: 'image/png', buffer: image });
      await expect(guest.getByAltText('Your registration photo preview')).toBeVisible();
      expect(await guest.locator('body').evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(390);
      await guest.screenshot({ path: '.local/qa/self-registration-mobile.png', fullPage: true });
      await guest.getByRole('button', { name: 'Register and check in' }).click();
      await expect(
        guest.getByRole('heading', {
          name: 'Welcome Self Registered Guest to the party, Ready for the Celebration?',
          exact: true,
        }),
      ).toBeVisible();
      await expect(guest.getByRole('list', { name: 'Event activities' })).toHaveCount(0);
      await expect(
        guest.getByRole('link', { name: 'All rights reserved - MCH IT Team' }),
      ).toHaveAttribute('href', '/login');
      expect(await guest.locator('body').evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(390);
      await guest.screenshot({
        path: '.local/qa/registration-activities-mobile.png',
        fullPage: true,
      });
      await guest.setViewportSize({ width: 1280, height: 900 });
      const confirmation = guest.locator('.checkin-confirmation > h2');
      expect(
        await confirmation.evaluate(
          (el) =>
            el.getBoundingClientRect().height <= parseFloat(getComputedStyle(el).lineHeight) + 1,
        ),
      ).toBe(true);
      expect(await guest.locator('body').evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(
        1280,
      );
      await guest.screenshot({
        path: '.local/qa/registration-activities-desktop.png',
        fullPage: true,
      });
      await expect(
        page.getByRole('cell', { name: 'Self Registered Guest', exact: true }),
      ).toBeVisible();
      await expect(
        page
          .getByRole('row')
          .filter({ hasText: 'Self Registered Guest' })
          .getByRole('cell', { name: 'Group 4', exact: true }),
      ).toBeVisible();
      await expect(page.getByAltText('Photo of Self Registered Guest')).toBeVisible();
      const listing = await (
        await page.request.get(`/api/attendance/${eventId}/entries?search=Self`)
      ).json();
      expect(listing.items).toHaveLength(1);
      expect((await guest.request.get(listing.items[0].photoUrl)).status()).toBe(401);
      const pool = await (await page.request.get(`/api/prizes?eventId=${eventId}`)).json();
      expect(pool.items).toHaveLength(0);
      await page.screenshot({ path: '.local/qa/direct-attendance.png', fullPage: true });
    } finally {
      await guest.close();
    }
  });
  test('attendance corrections retain history, photos and event-scoped records', async ({
    page,
  }) => {
    await login(page);
    await page.goto('/admin/attendance');
    await page
      .getByRole('button', { name: 'Attendance history for Self Registered Guest' })
      .click();
    const dialog = page.getByRole('dialog');
    await dialog
      .getByLabel('Correction reason')
      .fill('Guest registration was checked for the wrong arrival.');
    await dialog.getByRole('button', { name: 'Void attendance' }).click();
    await expect(dialog.getByRole('button', { name: 'Restore attendance' })).toBeVisible();
    await dialog
      .getByLabel('Correction reason')
      .fill('Guest arrival has now been verified by the event team.');
    await dialog.getByRole('button', { name: 'Restore attendance' }).click();
    await expect(dialog.getByRole('button', { name: 'Void attendance' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Close dialog' }).click();
    await expect(page.getByAltText('Photo of Self Registered Guest')).toBeVisible();
  });
  test('staff sees attendance and photos but cannot create registrations or access admin tools', async ({
    page,
  }) => {
    await login(page, true);
    await expect(
      page.getByRole('cell', { name: 'Self Registered Guest', exact: true }),
    ).toBeVisible();
    await expect(page.getByAltText('Photo of Self Registered Guest')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Register attendance', exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Attendance history for/ })).toHaveCount(0);
    expect((await api(page, `/attendance/${eventId}/register`, {})).status()).toBe(403);
  });
  test('closing registration blocks new registrations and keeps attendance history', async ({
    page,
    browser,
  }) => {
    await login(page);
    const current = (await (await page.request.get('/api/events')).json()).items.find(
      (event: { id: string }) => event.id === eventId,
    );
    expect(
      (
        await api(page, `/events/${eventId}`, { ...current, registrationOpen: false }, 'PUT')
      ).status(),
    ).toBe(200);
    const guest = await browser.newPage();
    try {
      await guest.goto(`${new URL(page.url()).origin}/attendance/${code}`);
      await expect(guest.getByRole('heading', { name: 'Registration is closed' })).toBeVisible();
      await expect(guest.getByLabel('Name', { exact: true })).toHaveCount(0);
    } finally {
      await guest.close();
    }
    await page.goto('/admin/attendance');
    await expect(
      page.getByRole('button', { name: 'Register attendance', exact: true }),
    ).toBeDisabled();
    await expect(page.getByText('2 attendance records', { exact: true })).toBeVisible();
    const exported = await page.request.get(`/api/attendance/${eventId}/export?recordedOnly=true`);
    expect(exported.status()).toBe(200);
    const [header, ...records] = (await exported.text()).trim().split('\r\n');
    expect(records).toHaveLength(2);
    expect(header).toContain('"Group"');
    expect(records.find((line) => line.includes('"Self Registered"'))).toContain('"Group 4"');
  });
});
