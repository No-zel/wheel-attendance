import type { RaffleDraw } from '@wheel/shared';
export const pendingWheelSpeed = 2 * Math.PI;
export const wheelSettleMs = 900;

export function winnerSettle(from: number, target: number) {
  const tau = 2 * Math.PI;
  let distance = (((target - from) % tau) + tau) % tau;
  // Enough runway to preserve forward motion while braking to the verified winner.
  if (distance < (pendingWheelSpeed * (wheelSettleMs / 1000)) / 3) distance += tau;
  return from + distance;
}

export function settleRotation(from: number, to: number, progress: number) {
  const amount = Math.max(0, Math.min(1, progress));
  return (
    from +
    (to - from) * (3 * amount ** 2 - 2 * amount ** 3) +
    pendingWheelSpeed * (wheelSettleMs / 1000) * amount * (1 - amount) ** 2
  );
}
export function wheelMotion(
  draw: RaffleDraw,
  now: number,
  segments = draw.segments,
  targetSegment = draw.targetSegment,
) {
  const start = Date.parse(draw.startsAt),
    end = Date.parse(draw.revealAt),
    progress = Math.max(0, Math.min(1, (now - start) / Math.max(1, end - start))),
    step = (2 * Math.PI) / segments;
  const target =
    2 * Math.PI * 8 +
    ((((-Math.PI / 2 - (targetSegment + 0.5) * step) % (2 * Math.PI)) + 2 * Math.PI) %
      (2 * Math.PI));
  return {
    progress,
    // Never come to rest on an unrelated name while waiting for a verified reveal.
    rotation:
      target * (1 - Math.pow(1 - progress, 4)) +
      (Math.max(0, now - start) / 1000) * pendingWheelSpeed,
    target,
    step,
    spinning: draw.status === 'spinning' && now >= start,
  };
}
