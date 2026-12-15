import { WHEEL_SETTLE_MS, type RaffleDraw } from '@wheel/shared';
export const pendingWheelSpeed = 8 * Math.PI;
export const wheelSettleMs = WHEEL_SETTLE_MS;
export const wheelStartMs = 2000;
export const winnerHoldMs = 2500;

export function wheelTickSpeed(from: number, to: number, elapsedMs: number) {
  if (elapsedMs <= 0 || elapsedMs > 150) return 0;
  const speed = ((to - from) * 1000) / elapsedMs;
  // Space the clicks evenly around the wheel so dense rosters do not drown out the slowdown.
  const tickAngle = (2 * Math.PI) / 24;
  return speed >= 0.35 && Math.floor(to / tickAngle) > Math.floor(from / tickAngle) ? speed : 0;
}

export function winnerSettle(from: number, target: number) {
  const tau = 2 * Math.PI;
  let distance = (((target - from) % tau) + tau) % tau;
  // Enough runway to preserve forward motion while braking to the verified winner.
  const minimum = (pendingWheelSpeed * (wheelSettleMs / 1000)) / 5;
  while (distance < minimum) distance += tau;
  return from + distance;
}

export function settleRotation(from: number, to: number, progress: number) {
  const amount = Math.max(0, Math.min(1, progress));
  const distance = to - from;
  if (distance <= 0) return to;
  // Match cruising speed, brake early, then creep through the final approach.
  const exponent = (pendingWheelSpeed * (wheelSettleMs / 1000)) / distance;
  return from + distance * (1 - (1 - amount) ** exponent);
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
  const elapsed = Math.max(0, now - start) / 1000,
    rampSeconds = wheelStartMs / 1000,
    ramp = Math.min(1, elapsed / rampSeconds);
  const target =
    2 * Math.PI * 8 +
    ((((-Math.PI / 2 - (targetSegment + 0.5) * step) % (2 * Math.PI)) + 2 * Math.PI) %
      (2 * Math.PI));
  return {
    progress,
    // Never come to rest on an unrelated name while waiting for a verified reveal.
    // Integrate a smooth acceleration from rest, then keep moving until verification.
    rotation:
      pendingWheelSpeed *
      (rampSeconds * ((3 / 5) * ramp ** 5 - (2 / 7) * ramp ** 7) +
        Math.max(0, elapsed - rampSeconds)),
    target,
    step,
    spinning: draw.status === 'spinning' && now >= start,
  };
}
