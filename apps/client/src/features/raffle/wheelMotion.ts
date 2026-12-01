import type { RaffleDraw } from '@wheel/shared';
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
    rotation: target * (1 - Math.pow(1 - progress, 4)),
    target,
    step,
    spinning: draw.status === 'spinning' && now >= start && now < end,
  };
}
