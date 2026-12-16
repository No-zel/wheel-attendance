import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SPIN_DURATION_MS,
  spinDurationSchema,
  prizeInputSchema,
  namePickerListSchema,
  type RaffleDraw,
} from '@wheel/shared';
import {
  wheelMotion,
  settleRotation,
  winnerSettle,
  pendingWheelSpeed,
  wheelSettleMs,
  wheelStartMs,
  wheelTickSpeed,
} from '../../client/src/features/raffle/wheelMotion.js';

const draw: RaffleDraw = {
  id: 'motion-test',
  eventId: '',
  prizeId: '',
  prize: { name: '', category: '', description: '' },
  status: 'spinning',
  startsAt: '2026-12-02T00:00:00Z',
  revealAt: '2026-12-02T00:00:03Z',
  poolSize: 2,
  segments: 2,
  targetSegment: 0,
  wheelNames: ['Grace Oblina', 'Paul Yabut'],
  winner: null,
  imageUrl: null,
  previousDrawId: null,
  redrawReason: null,
  requireConfirmation: true,
};
test('a delayed reveal keeps the wheel moving, with no locally chosen winner', () => {
  const deadline = Date.parse(draw.revealAt);
  const first = wheelMotion(draw, deadline),
    later = wheelMotion(draw, deadline + 1500);
  assert.equal(first.spinning, true);
  assert.equal(later.spinning, true);
  assert.ok(later.rotation > first.rotation + 1);
  assert.equal(
    wheelMotion(
      {
        ...draw,
        winner: {
          name: 'Paul Yabut',
          department: null,
          status: 'pending',
          claimedAt: null,
          segment: 1,
        },
      },
      deadline,
    ).rotation,
    first.rotation,
  );
});
test('verified settling stays forward and ends exactly at the winner for small and large pools', () => {
  for (const count of [1, 2, 3, 500]) {
    for (const segment of [0, count - 1]) {
      for (const from of [0, 0.1, 21.5, 225.3]) {
        const target = wheelMotion(draw, Date.parse(draw.revealAt), count, segment).target;
        const to = winnerSettle(from, target);
        let previous = from;
        for (let step = 0; step <= 100; step++) {
          const rotation = settleRotation(from, to, step / 100);
          assert.ok(rotation >= previous - 1e-10);
          assert.ok(rotation <= to + 1e-10);
          previous = rotation;
        }
        const error = to + (segment + 0.5) * ((2 * Math.PI) / count) + Math.PI / 2;
        assert.ok(Math.abs(Math.atan2(Math.sin(error), Math.cos(error))) < 1e-10);
      }
    }
  }
});

test('pending motion accelerates smoothly from rest before cruising through the reveal deadline', () => {
  const start = Date.parse(draw.startsAt);
  assert.equal(wheelMotion(draw, start - 100).rotation, 0);
  assert.equal(wheelMotion(draw, start).rotation, 0);
  const halfSecond = wheelMotion(draw, start + 500).rotation;
  assert.ok(halfSecond > 0.003 && halfSecond < 0.01);
  assert.ok(wheelMotion(draw, start + 1000).rotation < 0.3);
  let previousDistance = 0;
  for (let ms = 100; ms <= wheelStartMs; ms += 100) {
    const distance =
      wheelMotion(draw, start + ms).rotation - wheelMotion(draw, start + ms - 100).rotation;
    assert.ok(distance > previousDistance);
    assert.ok(distance < pendingWheelSpeed / 10);
    previousDistance = distance;
  }
  for (let ms = wheelStartMs + 100; ms <= 6000; ms += 100) {
    const distance =
      wheelMotion(draw, start + ms).rotation - wheelMotion(draw, start + ms - 100).rotation;
    assert.ok(Math.abs(distance - pendingWheelSpeed / 10) < 1e-10);
  }
});
test('winner braking matches the running speed and only decelerates', () => {
  const seconds = wheelSettleMs / 1000;
  for (let target = 0; target < 2 * Math.PI; target += 0.05) {
    const from = 21.5;
    const to = winnerSettle(from, target);
    const distance = to - from;
    assert.ok(distance >= (pendingWheelSpeed * seconds) / 7 - 1e-10);
    assert.ok(distance < (pendingWheelSpeed * seconds) / 7 + 2 * Math.PI);
    const initialSpeed = (settleRotation(from, to, 0.00001) - from) / (seconds * 0.00001);
    assert.ok(Math.abs(initialSpeed - pendingWheelSpeed) < 0.001);
    const finalHalfSecond = to - settleRotation(from, to, 0.8);
    assert.ok(finalHalfSecond > 0.006 && finalHalfSecond < 0.04);
    assert.equal(settleRotation(from, to, 1), to);
  }
});

test('wheel clicks spread out during braking and go quiet as the wheel comes to rest', () => {
  const from = 0;
  const to = winnerSettle(from, 0);
  const ticks: number[] = [];
  for (let ms = 16; ms <= wheelSettleMs; ms += 16) {
    const previous = settleRotation(from, to, (ms - 16) / wheelSettleMs);
    const rotation = settleRotation(from, to, ms / wheelSettleMs);
    if (wheelTickSpeed(previous, rotation, 16)) ticks.push(ms);
  }
  assert.ok(ticks.filter((ms) => ms <= 500).length > ticks.filter((ms) => ms > 1000).length);
  assert.ok(ticks.some((ms) => ms > 1000));
  assert.ok(ticks.every((ms) => ms < 2000));
  assert.equal(wheelTickSpeed(to, to, 16), 0);
  assert.equal(wheelTickSpeed(0, to, 2500), 0);
});

test('spin durations default to five seconds and validate whole seconds including braking', () => {
  assert.equal(SPIN_DURATION_MS, 5000);
  assert.equal(prizeInputSchema.shape.spinDurationMs.parse(undefined), 5000);
  assert.equal(namePickerListSchema.shape.spinDurationMs.parse(undefined), 5000);
  for (const duration of [5000, 8000, 30000])
    assert.equal(spinDurationSchema.parse(duration), duration);
  for (const duration of [0, 3000, 5500, 31000])
    assert.equal(spinDurationSchema.safeParse(duration).success, false);
  assert.equal(wheelSettleMs, 2500);
});
