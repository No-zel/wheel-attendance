import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RaffleDraw } from '@wheel/shared';
import {
  wheelMotion,
  settleRotation,
  winnerSettle,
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
