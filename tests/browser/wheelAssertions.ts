import { expect, type Page } from '@playwright/test';

export async function captureWheelNames(page: Page) {
  await page.addInitScript(() => {
    const painted = new Set<string>(),
      angles = new Map<string, number>(),
      stats = { texts: 0 },
      original = CanvasRenderingContext2D.prototype.fillText;
    Object.defineProperty(window, 'wheelPaintedNames', { value: painted });
    Object.defineProperty(window, 'wheelPaintedAngles', { value: angles });
    Object.defineProperty(window, 'wheelPaintStats', { value: stats });
    const announcements: { name: string; aligned: boolean; motion: string | undefined }[] = [];
    Object.defineProperty(window, 'wheelAnnouncements', { value: announcements });
    new MutationObserver(() => {
      const name = document.querySelector(
        '.winner-announcement h3, .projector-winner h3',
      )?.textContent;
      if (!name || announcements.some((item) => item.name === name)) return;
      const angle = angles.get(name),
        face = document.querySelector<HTMLCanvasElement>('.wheel-face');
      if (angle === undefined || !face) return;
      const matrix = new DOMMatrixReadOnly(getComputedStyle(face).transform),
        difference = angle + Math.atan2(matrix.b, matrix.a) + Math.PI / 2;
      announcements.push({
        name,
        aligned: Math.abs(Math.atan2(Math.sin(difference), Math.cos(difference))) < 0.01,
        motion: face.dataset.motion,
      });
    }).observe(document, { childList: true, subtree: true });
    CanvasRenderingContext2D.prototype.fillText = function (...args) {
      painted.add(args[0]);
      stats.texts++;
      const matrix = this.getTransform();
      angles.set(args[0], Math.atan2(matrix.b, matrix.a));
      return original.apply(this, args);
    };
  });
}

export async function expectWheelLandedAtAnnouncement(page: Page, name: string) {
  await expect
    .poll(() =>
      page.evaluate(
        (value) =>
          (
            window as unknown as {
              wheelAnnouncements: { name: string; aligned: boolean; motion: string }[];
            }
          ).wheelAnnouncements.find((item) => item.name === value),
        name,
      ),
    )
    .toEqual({ name, aligned: true, motion: 'settled' });
}

export async function expectWheelName(page: Page, name: string) {
  await expect
    .poll(() =>
      page.evaluate(
        (value) =>
          (window as unknown as { wheelPaintedNames: Set<string> }).wheelPaintedNames.has(value),
        name,
      ),
    )
    .toBe(true);
}

export async function expectWheelWinner(page: Page, name: string) {
  await expect
    .poll(() =>
      page.evaluate((value) => {
        const angle = (
          window as unknown as { wheelPaintedAngles: Map<string, number> }
        ).wheelPaintedAngles.get(value);
        const face = document.querySelector<HTMLCanvasElement>('.wheel-face');
        if (angle === undefined || !face) return false;
        const matrix = new DOMMatrixReadOnly(getComputedStyle(face).transform),
          difference = angle + Math.atan2(matrix.b, matrix.a) + Math.PI / 2;
        return Math.abs(Math.atan2(Math.sin(difference), Math.cos(difference))) < 0.01;
      }, name),
    )
    .toBe(true);
}

export async function expectCachedWheelSpin(page: Page) {
  await expect
    .poll(() => page.locator('.wheel-face').evaluate((el) => (el as HTMLElement).style.transform))
    .not.toBe('rotate(0rad)');
  const sample = await page.evaluate(async () => {
    const face = document.querySelector<HTMLCanvasElement>('.wheel-face')!,
      stats = (window as unknown as { wheelPaintStats: { texts: number } }).wheelPaintStats,
      before = { texts: stats.texts, width: face.width, height: face.height },
      rotations = new Set<string>();
    for (let i = 0; i < 12; i++) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      rotations.add(face.style.transform);
    }
    return {
      before,
      after: { texts: stats.texts, width: face.width, height: face.height },
      rotations: rotations.size,
    };
  });
  expect(sample.rotations).toBeGreaterThan(1);
  expect(sample.after).toEqual(sample.before);
}
