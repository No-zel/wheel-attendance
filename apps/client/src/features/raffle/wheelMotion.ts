import { WHEEL_SETTLE_MS, type RaffleDraw } from '@wheel/shared';
export const pendingWheelSpeed = 8 * Math.PI;
export const wheelSettleMs = WHEEL_SETTLE_MS;
export const wheelStartMs = 2000;
export const winnerHoldMs = 2500;
const openingCreep = 0.008;
const landingCreep = 0.02;
const maximumBrakingExponent = 7;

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
  const minimum = (pendingWheelSpeed * (wheelSettleMs / 1000)) / maximumBrakingExponent;
  while (distance < minimum) distance += tau;
  return from + distance;
}

export function settleRotation(from: number, to: number, progress: number) {
  const amount = Math.max(0, Math.min(1, progress));
  const distance = to - from;
  if (distance <= 0) return to;
  // Brake early, then cover the last part with a small but visible crawl.
  // Match cruising speed at the start of the blend.
  const initialSlope = (pendingWheelSpeed * (wheelSettleMs / 1000)) / distance;
  const exponent = (initialSlope - 2 * landingCreep) / (1 - landingCreep);
  const remaining = 1 - amount;
  return (
    to - distance * ((1 - landingCreep) * remaining ** exponent + landingCreep * remaining ** 2)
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
  const elapsed = Math.max(0, now - start) / 1000,
    rampSeconds = wheelStartMs / 1000,
    ramp = Math.min(1, elapsed / rampSeconds);
  const rampDistance =
    openingCreep * ramp ** 3 * (1 - ramp / 2) +
    (1 - openingCreep) * ((4 / 7) * ramp ** 7 - ramp ** 9 / 3);
  const target =
    2 * Math.PI * 8 +
    ((((-Math.PI / 2 - (targetSegment + 0.5) * step) % (2 * Math.PI)) + 2 * Math.PI) %
      (2 * Math.PI));
  return {
    progress,
    // Never come to rest on an unrelated name while waiting for a verified reveal.
    // Integrate a smooth acceleration from rest, then keep moving until verification.
    rotation: pendingWheelSpeed * (rampSeconds * rampDistance + Math.max(0, elapsed - rampSeconds)),
    target,
    step,
    spinning: draw.status === 'spinning' && now >= start,
  };
}
