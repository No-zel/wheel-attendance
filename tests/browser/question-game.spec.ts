import { test, expect } from '@playwright/test';
import { config } from 'dotenv';
config({ quiet: true });

test('long questions and all choices fit the projector without scrolling', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const question = 'Which of the following answers best explains the question on this screen? '
    .repeat(8)
    .slice(0, 500);
  await page.route('**/api/public/events/*/question-game', (route) =>
    route.fulfill({
      json: {
        version: 1,
        serverTime: new Date().toISOString(),
        phase: 'revealed',
        question,
        answers: Array.from({ length: 4 }, (_, index) =>
          `Option ${index + 1}: ${'A detailed explanation of this answer. '.repeat(5)}`.slice(
            0,
            180,
          ),
        ),
        correctAnswer: 'D',
        revealAt: null,
        choiceReveal: null,
      },
    }),
  );
  await page.goto('/display/question-game/projector-fit');
  await expect(page.getByRole('heading', { name: question.trim(), exact: true })).toBeVisible();
  await expect(page.locator('.question-answer')).toHaveCount(4);
  for (const [width, height] of [
    [1024, 576],
    [844, 390],
    [390, 600],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(() =>
        page.locator('.question-projector-board').evaluate((board) => {
          const content = board.getBoundingClientRect();
          const frame = board.parentElement!.getBoundingClientRect();
          return (
            document.documentElement.scrollHeight <= window.innerHeight &&
            document.documentElement.scrollWidth <= window.innerWidth &&
            content.top >= frame.top - 1 &&
            content.bottom <= frame.bottom + 1
          );
        }),
      )
      .toBe(true);
  }
});

test('question game stages sync to projector, recover after reload and support timed and immediate answers', async ({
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
  const code = `questions-${Date.now()}`;
  const created = await page.request.post('/api/events', {
    headers: { 'X-CSRF-Token': csrf },
    data: {
      code,
      name: 'Question Game Night',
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
  await page.goto('/admin/question-game');
  const display = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  try {
    await display.goto(`${new URL(page.url()).origin}/display/question-game/${code}`);
    await expect(
      display.getByRole('heading', { name: 'Think fast. Choose your side.' }),
    ).toBeVisible();
    await expect(display.getByRole('button', { name: 'Show answer now' })).toHaveCount(0);
    await display.screenshot({ path: '.local/question-game-waiting.png', fullPage: true });
    await page
      .getByLabel('Question', { exact: true })
      .fill('Which planet is known as the Red Planet?');
    for (const [i, answer] of ['Venus', 'Mars', 'Jupiter', 'Saturn'].entries()) {
      await page.getByLabel(`Answer ${'ABCD'[i]}`, { exact: true }).fill(answer);
    }
    await page.getByRole('combobox', { name: 'Correct answer', exact: true }).selectOption('B');
    await page.getByRole('button', { name: 'Add to presets', exact: true }).click();
    const presets = page.getByRole('region', { name: 'Question presets', exact: true });
    await expect(presets.locator('.question-preset-card')).toHaveCount(1);
    await presets.getByRole('button', { name: 'Import CSV', exact: true }).click();
    const importer = page.getByRole('dialog', { name: 'Import question CSV' });
    await importer.getByLabel('Question CSV file').setInputFiles({
      name: 'questions.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        'question,a,b,c,d,correct_answer\r\nHow many sides does a triangle have?,Two,Three,Four,Five,B\r\n',
      ),
    });
    await importer.getByRole('button', { name: 'Preview CSV' }).click();
    await expect(importer.getByRole('list', { name: 'Question CSV preview' })).toContainText(
      'How many sides does a triangle have?',
    );
    await expect(presets.locator('.question-preset-card')).toHaveCount(1);
    await importer.getByRole('button', { name: 'Import 1 question', exact: true }).click();
    await expect(importer).toHaveCount(0);
    await expect(presets.locator('.question-preset-card')).toHaveCount(2);
    await page.reload();
    await expect(presets.locator('.question-preset-card')).toHaveCount(2);
    await expect(
      display.getByRole('heading', { name: 'Think fast. Choose your side.' }),
    ).toBeVisible();
    const triangle = presets
      .locator('.question-preset-card')
      .filter({ hasText: 'How many sides does a triangle have?' });
    await triangle.getByRole('button', { name: 'Load question', exact: true }).click();
    await page.getByLabel('Answer D', { exact: true }).fill('Six');
    await page.getByRole('button', { name: 'Save preset changes', exact: true }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Question preset saved.' }),
    ).toBeVisible();
    const planet = presets
      .locator('.question-preset-card')
      .filter({ hasText: 'Which planet is known as the Red Planet?' });
    await planet.getByRole('button', { name: 'Load question', exact: true }).click();
    await expect(page.getByLabel('Question', { exact: true })).toHaveValue(
      'Which planet is known as the Red Planet?',
    );
    await expect(
      display.getByRole('heading', { name: 'Think fast. Choose your side.' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Show question', exact: true }).click();
    await expect(
      display.getByRole('heading', { name: 'Which planet is known as the Red Planet?' }),
    ).toBeVisible();
    await expect(display.locator('.question-answer')).toHaveCount(0);
    const questionTitle = display.locator('.question-stage-title');
    await expect(questionTitle).toHaveCSS('animation-name', 'question-title-enter');
    await expect(display.locator('.question-christmas-entrance')).toBeVisible();
    await expect
      .poll(() => questionTitle.evaluate((element) => element.getAnimations()[0]?.playState))
      .toBe('finished');
    await display.screenshot({
      path: '.local/question-game-christmas-question.png',
      fullPage: true,
    });
    await expect(display.locator('.question-christmas-entrance')).toHaveCount(0);
    await display.reload();
    await expect(
      display.getByRole('heading', { name: 'Which planet is known as the Red Planet?' }),
    ).toBeVisible();
    await expect(questionTitle).toHaveCSS('animation-name', 'none');
    await triangle.getByRole('button', { name: 'Remove preset', exact: true }).click();
    await expect(presets.locator('.question-preset-card')).toHaveCount(1);
    await expect(
      display.getByRole('heading', { name: 'Which planet is known as the Red Planet?' }),
    ).toBeVisible();
    let publicState = await (
      await display.request.get(`/api/public/events/${code}/question-game`)
    ).json();
    expect(publicState.answers).toBeNull();
    expect(publicState.correctAnswer).toBeNull();
    await page.getByRole('button', { name: 'Reveal next answer (A)', exact: true }).click();
    const spotlight = display.getByRole('dialog', { name: 'Answer A', exact: true });
    await expect(spotlight).toBeVisible();
    await expect(spotlight).toContainText('Venus');
    await expect(spotlight).not.toContainText('UNWRAP YOUR NEXT CHOICE');
    await expect(spotlight).not.toContainText('Mars');
    await expect(display.locator('.question-answer')).toHaveCount(0);
    await expect
      .poll(() => spotlight.evaluate((element) => getComputedStyle(element).opacity))
      .toBe('1');
    await display.screenshot({ path: '.local/question-game-answer-reveal.png', fullPage: true });
    await expect(spotlight).toHaveCount(0);
    await expect(display.locator('.question-answer')).toHaveCount(1);
    await expect(display.locator('.question-answer')).toContainText('Venus');
    await expect(page.getByRole('button', { name: 'Start countdown', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Show answer now', exact: true })).toBeDisabled();
    await display.reload();
    await expect(display.locator('.question-answer')).toHaveCount(1);
    await expect(display.getByRole('dialog')).toHaveCount(0);
    await page.reload();
    await page.getByRole('button', { name: 'Reveal next answer (B)', exact: true }).click();
    await expect(display.getByRole('dialog', { name: 'Answer B', exact: true })).toContainText(
      'Mars',
    );
    await expect(display.locator('.question-answer')).toHaveCount(1);
    await expect(display.locator('.question-answer')).toContainText('Venus');
    await display.getByRole('button', { name: 'Close answer reveal', exact: true }).click();
    await page.getByRole('button', { name: 'Close answer reveal', exact: true }).click();
    await expect(display.locator('.question-answer')).toHaveCount(2);
    publicState = await (
      await display.request.get(`/api/public/events/${code}/question-game`)
    ).json();
    expect(publicState.answers).toEqual(['Venus', 'Mars']);
    expect(publicState.correctAnswer).toBeNull();
    await page.getByRole('button', { name: /Reveal A.D choices/, exact: true }).click();
    await expect(display.locator('.question-answer')).toHaveCount(4);
    await expect(display.getByRole('dialog')).toHaveCount(0);
    await expect(display.locator('.question-answer.is-correct')).toHaveCount(0);
    await page.getByLabel('Countdown (seconds)').fill('10');
    await page.getByRole('button', { name: 'Start countdown', exact: true }).click();
    await expect(display.locator('.question-countdown')).toBeVisible();
    await display.screenshot({ path: '.local/question-game-countdown.png', fullPage: true });
    await page.getByRole('button', { name: 'Show answer now', exact: true }).click();
    await expect(display.locator('.question-answer.is-correct')).toContainText('Mars');
    await display.reload();
    await expect(display.locator('.question-answer.is-correct')).toContainText('Mars');
    await page.reload();
    await expect(page.locator('.question-answer.is-correct')).toContainText('Mars');
    await page.screenshot({ path: '.local/question-game-admin.png', fullPage: true });
    await page.getByRole('button', { name: 'Show question', exact: true }).click();
    await expect(display.locator('.question-answer')).toHaveCount(0);
    await expect(questionTitle).toHaveCSS('animation-name', 'question-title-enter');
    await display.emulateMedia({ reducedMotion: 'reduce' });
    await expect(display.locator('.question-christmas-entrance')).toBeHidden();
    for (const [index, letter] of [...'ABCD'].entries()) {
      await page
        .getByRole('button', { name: `Reveal next answer (${letter})`, exact: true })
        .click();
      const reveal = display.getByRole('dialog', { name: `Answer ${letter}`, exact: true });
      await expect(reveal).toBeVisible();
      await expect(display.locator('.question-answer')).toHaveCount(index);
      await expect(reveal).toHaveCSS('animation-name', 'none');
      await display.getByRole('button', { name: 'Close answer reveal', exact: true }).click();
      await page.getByRole('button', { name: 'Close answer reveal', exact: true }).click();
      await expect(display.locator('.question-answer')).toHaveCount(index + 1);
    }
    await page.getByLabel('Countdown (seconds)').fill('2');
    await page.getByRole('button', { name: 'Start countdown', exact: true }).click();
    await expect(display.locator('.question-countdown')).toBeVisible();
    publicState = await (
      await display.request.get(`/api/public/events/${code}/question-game`)
    ).json();
    expect(publicState.correctAnswer).toBeNull();
    await expect(display.locator('.question-answer.is-correct')).toContainText('Mars');
    await page.getByRole('button', { name: 'Clear display', exact: true }).click();
    await expect(
      display.getByRole('heading', { name: 'Think fast. Choose your side.' }),
    ).toBeVisible();
    await page
      .getByLabel('Question', { exact: true })
      .fill('Will this stay hidden while disconnected?');
    await page.getByRole('button', { name: 'Show question', exact: true }).click();
    await page.getByRole('button', { name: /Reveal A.D choices/, exact: true }).click();
    await page.getByLabel('Countdown (seconds)').fill('2');
    await page.getByRole('button', { name: 'Start countdown', exact: true }).click();
    await expect(display.locator('.question-countdown')).toBeVisible();
    await display.route('**/api/public/events/*/question-game', (route) => route.abort());
    await expect(
      display.getByText(/Waiting for the host connection to confirm the answer/),
    ).toBeVisible({ timeout: 10000 });
    await expect(display.locator('.question-answer.is-correct')).toHaveCount(0);
    await display.unroute('**/api/public/events/*/question-game');
    await expect(display.locator('.question-answer.is-correct')).toContainText('Mars');
    await display.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() => display.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
  } finally {
    await display.close();
  }
});
