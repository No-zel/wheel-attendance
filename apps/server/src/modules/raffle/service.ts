import { randomInt } from 'node:crypto';
import type { Knex } from 'knex';
import { WHEEL_SETTLE_MS, type RaffleDraw, type RaffleState } from '@wheel/shared';
import { HttpError } from '../../middleware/errors.js';
import { audit } from '../../utils/audit.js';
import { lockEvent, assertNoDraw, assertEditable } from '../events/management.js';
import { prizesRepository, type PrizeRow } from '../prizes/repository.js';
import { raffleRepository, type DrawRow } from './repository.js';
import { eventRepository, type EventRow } from '../events/repository.js';
import type { Notify } from '../events/routes.js';

export function raffleService(db: Knex, notify: Notify) {
  const repo = raffleRepository(db);
  async function serialize(draw: DrawRow, now: Date, reader = repo): Promise<RaffleDraw> {
    // Both persisted status and the reveal deadline gate identity serialization.
    const row =
      draw.status !== 'spinning' && draw.reveal_at <= now
        ? await reader.winner(draw.id)
        : undefined;
    return {
      id: draw.id,
      eventId: draw.event_id,
      prizeId: draw.prize_id,
      prize: draw.prize_snapshot,
      status: draw.status,
      startsAt: draw.starts_at.toISOString(),
      revealAt: draw.reveal_at.toISOString(),
      poolSize: draw.pool_size,
      segments: draw.animation_segments,
      targetSegment: draw.animation_target,
      wheelNames: await reader.wheelNames(draw.id),
      winner: row
        ? {
            name: row.name,
            department: row.department,
            status: row.status,
            claimedAt: row.claimedAt ? new Date(row.claimedAt).toISOString() : null,
            segment: row.segment,
          }
        : null,
      imageUrl: draw.prize_image_data ? `/api/public/raffle/draws/${draw.id}/image` : null,
      previousDrawId: draw.previous_draw_id,
      redrawReason: draw.redraw_reason,
      requireConfirmation: draw.rules_snapshot.requireConfirmation ?? true,
    };
  }
  async function revealDue(eventId: string) {
    const changed = await db.transaction(async (tx) => {
      await lockEvent(tx, eventId);
      const r = raffleRepository(tx),
        draw = await r.latest(eventId),
        now = await r.now();
      if (!draw || draw.status !== 'spinning' || draw.reveal_at > now) return false;
      if (!(await r.winnerRow(draw.id)))
        throw new HttpError(409, 'Draw selection is incomplete. Administrator review is required.');
      await r.reveal(draw.id);
      await audit(tx, null, eventId, 'raffle.revealed', 'raffle_draw', draw.id);
      if (draw.rules_snapshot.requireConfirmation === false) {
        await r.confirm(draw.id, null);
        await audit(tx, null, eventId, 'raffle.auto-confirmed', 'raffle_draw', draw.id);
      }
      return true;
    });
    if (changed) {
      notify(eventId, 'raffle:revealed');
      notify(eventId, 'prize:updated');
    }
    return changed;
  }
  async function state(eventId: string): Promise<RaffleState> {
    return readState(eventId, false);
  }
  async function buildDraw(
    tx: Knex,
    event: EventRow,
    prize: PrizeRow,
    actor: string,
    requestId: string,
    previousId?: string,
  ) {
    const r = raffleRepository(tx),
      excluded = previousId ? await r.ancestors(previousId) : [],
      pool = await r.pool(event, prize.allow_previous_winners, excluded);
    if (!pool.length)
      throw new HttpError(
        409,
        'No eligible participants remain for this prize. No draw was created.',
      );
    const winner = pool[randomInt(pool.length)]!;
    // The pre-reveal animation target remains independent of the selected participant.
    const segments = Math.min(pool.length, 60),
      target = randomInt(segments),
      now = await r.now(),
      // Reserve the final slowdown within the prize's persisted duration.
      startsAt = now,
      revealAt = new Date(startsAt.getTime() + prize.spin_duration_ms - WHEEL_SETTLE_MS);
    const draw = await r.insertDraw({
      event_id: event.id,
      prize_id: prize.id,
      initiated_by: actor,
      request_id: requestId,
      status: 'spinning',
      starts_at: startsAt,
      reveal_at: revealAt,
      previous_draw_id: previousId ?? null,
      pool_size: pool.length,
      animation_segments: segments,
      animation_target: target,
      prize_snapshot: JSON.stringify({
        spinDurationMs: prize.spin_duration_ms,
        name: prize.name,
        description: prize.description,
        category: prize.category,
      }),
      prize_image_data: prize.image_data,
      rules_snapshot: JSON.stringify({
        presentOnly: event.present_only,
        excludePreviousWinners: event.exclude_previous_winners,
        eligibleDepartmentId: event.eligible_department_id,
        allowPreviousWinners: prize.allow_previous_winners,
        requireConfirmation: event.require_confirmation,
      }),
    });
    await r.insertEntries(draw, pool);
    await r.selectWinner(draw, winner.participantId);
    await r.selectPrize(event.id, prize.id, now);
    // Chosen identity is deliberately absent from audit details until the recorded reveal.
    await audit(tx, actor, event.id, 'raffle.started', 'raffle_draw', draw.id, {
      prizeId: prize.id,
      poolSize: pool.length,
      previousDrawId: previousId ?? null,
      algorithm: 'crypto.randomInt',
    });
    return draw;
  }
  async function draw(eventId: string, actor: string, prizeId: string, requestId: string) {
    await revealDue(eventId);
    const selected = await db.transaction(async (tx) => {
      const event = await lockEvent(tx, eventId),
        r = raffleRepository(tx),
        existing = await r.request(requestId);
      if (existing) {
        if (
          existing.event_id !== eventId ||
          existing.prize_id !== prizeId ||
          existing.initiated_by !== actor
        )
          throw new HttpError(409, 'This request key belongs to a different draw.');
        return existing;
      }
      if (event.status !== 'active')
        throw new HttpError(409, 'Activate this event before drawing.');
      if (await r.redrawRequest(requestId))
        throw new HttpError(409, 'This request key belongs to a redraw request.');
      const pending = await r.pendingRedraw(eventId);
      if (pending && pending.prize_id !== prizeId)
        throw new HttpError(409, 'Start the requested replacement prize before another draw.');
      const prize = await prizesRepository(tx).lock(tx, prizeId, eventId);
      if (!prize || prize.status !== 'active')
        throw new HttpError(409, 'Select an active prize from this event.');
      await assertNoDraw(tx, eventId);
      const current = await prizesRepository(tx).lock(tx, prizeId, eventId);
      if (current!.awarded_quantity >= current!.quantity)
        throw new HttpError(409, 'No prize units remain.');
      const created = await buildDraw(
        tx,
        event,
        current!,
        actor,
        requestId,
        pending?.previous_draw_id,
      );
      if (pending) await r.completeRedraw(pending.request_id, created.id);
      return created;
    });
    notify(eventId, 'raffle:started');
    notify(eventId, 'prize:updated');
    return {
      serverTime: (await repo.now()).toISOString(),
      draw: await serialize(selected, await repo.now()),
    };
  }
  async function requestRedraw(
    eventId: string,
    actor: string,
    prizeId: string,
    requestId: string,
    previousId: string,
    reason: string,
  ) {
    await revealDue(eventId);
    await db.transaction(async (tx) => {
      const event = await lockEvent(tx, eventId),
        r = raffleRepository(tx);
      const existing = await r.redrawRequest(requestId);
      if (existing) {
        if (
          existing.event_id !== eventId ||
          existing.actor_id !== actor ||
          existing.prize_id !== prizeId ||
          existing.previous_draw_id !== previousId ||
          existing.reason !== reason
        )
          throw new HttpError(409, 'This request key belongs to a different redraw.');
        return;
      }
      if (await r.request(requestId))
        throw new HttpError(409, 'This request key belongs to a draw.');
      if (event.status !== 'active')
        throw new HttpError(409, 'Activate this event before drawing.');
      if (await r.pendingRedraw(eventId))
        throw new HttpError(409, 'Start the pending replacement before requesting another.');
      const prize = await prizesRepository(tx).lock(tx, prizeId, eventId);
      if (!prize || prize.status !== 'active')
        throw new HttpError(409, 'Select an active prize from this event.');
      const old = await r.get(previousId),
        winner = await r.winnerRow(previousId);
      if (!old || old.event_id !== eventId || old.prize_id !== prizeId)
        throw new HttpError(404, 'Original draw not found in this event.');
      if (
        !['revealed', 'confirmed'].includes(old.status) ||
        !winner ||
        winner.status === 'claimed' ||
        winner.status === 'redrawn'
      )
        throw new HttpError(409, 'Only revealed or confirmed, unclaimed winners can be redrawn.');
      const live = await r.latest(eventId);
      if (live?.status === 'spinning' || (live?.status === 'revealed' && live.id !== old.id))
        throw new HttpError(409, 'Resolve the current draw before requesting a replacement.');
      if (!(await r.pool(event, prize.allow_previous_winners, await r.ancestors(old.id))).length)
        throw new HttpError(409, 'No eligible participants remain for this prize.');
      await r.redraw(old.id, reason);
      await r.addRedrawRequest({
        request_id: requestId,
        event_id: eventId,
        prize_id: prizeId,
        previous_draw_id: old.id,
        actor_id: actor,
        reason,
      });
      await r.selectPrize(eventId, prizeId, await r.now());
      await audit(
        tx,
        actor,
        eventId,
        'raffle.redrawn',
        'raffle_draw',
        old.id,
        { replacementRequestId: requestId },
        reason,
      );
    });
    notify(eventId, 'raffle:redrawn');
    notify(eventId, 'prize:updated');
    return state(eventId);
  }
  async function confirm(eventId: string, id: string, actor: string) {
    await revealDue(eventId);
    await db.transaction(async (tx) => {
      const event = await lockEvent(tx, eventId);
      if (event.status !== 'active') throw new HttpError(409, 'This event is not active.');
      const r = raffleRepository(tx),
        draw = await r.get(id);
      if (!draw || draw.event_id !== eventId) throw new HttpError(404, 'Draw not found.');
      if (draw.status === 'confirmed') return;
      if (draw.status !== 'revealed')
        throw new HttpError(409, 'Wait for the recorded winner to be revealed.');
      await r.confirm(id, actor);
      await audit(tx, actor, eventId, 'raffle.confirmed', 'raffle_draw', id);
    });
    notify(eventId, 'raffle:confirmed');
    return state(eventId);
  }
  async function claim(eventId: string, id: string, actor: string) {
    await db.transaction(async (tx) => {
      const event = await lockEvent(tx, eventId);
      if (event.status === 'archived') throw new HttpError(409, 'Archived events are read only.');
      const r = raffleRepository(tx),
        draw = await r.get(id),
        winner = await r.winnerRow(id);
      if (!draw || draw.event_id !== eventId || !winner)
        throw new HttpError(404, 'Winner not found.');
      if (winner.status === 'claimed') return;
      if (draw.status !== 'confirmed' || winner.status !== 'confirmed')
        throw new HttpError(409, 'Confirm this winner before recording a claim.');
      await prizesRepository(tx).lock(tx, draw.prize_id, eventId);
      await r.claim(id, actor);
      await audit(tx, actor, eventId, 'prize.claimed', 'raffle_draw', id);
    });
    notify(eventId, 'prize:updated');
    return state(eventId);
  }
  async function history(eventId: string, page: number) {
    await revealDue(eventId);
    const now = await repo.now();
    return {
      items: await Promise.all((await repo.history(eventId, page)).map((d) => serialize(d, now))),
      total: await repo.historyCount(eventId),
      page,
      pageSize: 25,
    };
  }
  async function snapshot(eventId: string, id: string) {
    await revealDue(eventId);
    const draw = await repo.get(id),
      now = await repo.now();
    if (!draw || draw.event_id !== eventId) throw new HttpError(404, 'Draw not found.');
    if (draw.status === 'spinning' || draw.reveal_at > now)
      throw new HttpError(409, 'The immutable snapshot is available after reveal.');
    return {
      draw: await serialize(draw, now),
      selectedParticipantId: (await repo.winnerRow(id))?.participant_id,
      entries: await repo.entries(id),
      audit: await repo.audit(id),
    };
  }
  async function pool(eventId: string, prizeId: string) {
    return db.transaction(async (tx) => {
      await tx.raw('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const r = raffleRepository(tx),
        event = await eventRepository(tx).byId(eventId),
        prize = await prizesRepository(tx).get(prizeId);
      if (!event || !prize || prize.event_id !== eventId)
        throw new HttpError(404, 'Event or prize not found.');
      const current = await r.latest(eventId);
      if (current && ['spinning', 'revealed'].includes(current.status)) {
        if (current.prize_id !== prizeId)
          throw new HttpError(409, 'The participant pool is locked to the current draw.');
        return {
          items: (await r.entries(current.id)).map((e) => ({
            participantId: e.participantId,
            name: e.name,
            department: e.department,
            employeeId: e.employeeId,
          })),
        };
      }
      const pending = await r.pendingRedraw(eventId);
      return {
        items: await r.pool(
          event,
          prize.allow_previous_winners,
          pending?.prize_id === prizeId ? await r.ancestors(pending.previous_draw_id) : [],
        ),
      };
    });
  }
  async function selectPrize(eventId: string, actor: string, prizeId: string) {
    await revealDue(eventId);
    await db.transaction(async (tx) => {
      const event = await lockEvent(tx, eventId);
      assertEditable(event);
      await assertNoDraw(tx, eventId);
      const pending = await raffleRepository(tx).pendingRedraw(eventId);
      if (pending && pending.prize_id !== prizeId)
        throw new HttpError(409, 'Start the pending replacement before changing prizes.');
      const prize = await prizesRepository(tx).lock(tx, prizeId, eventId);
      if (!prize || prize.status !== 'active' || prize.awarded_quantity >= prize.quantity)
        throw new HttpError(409, 'Choose an active prize with available units.');
      const reader = raffleRepository(tx);
      await reader.selectPrize(eventId, prizeId, await reader.now());
      await audit(tx, actor, eventId, 'raffle.prize-selected', 'prize', prizeId);
    });
    notify(eventId, 'raffle:selection-updated');
    return state(eventId);
  }
  async function readState(eventId: string, publicOnly: boolean): Promise<RaffleState> {
    await revealDue(eventId);
    return db.transaction(async (tx) => {
      await tx.raw('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const reader = raffleRepository(tx),
        event = await eventRepository(tx).byId(eventId);
      if (!event || (publicOnly && event.status !== 'active'))
        throw new HttpError(404, 'This event is unavailable.');
      const row = await reader.latest(eventId),
        now = await reader.now(),
        live = row && ['spinning', 'revealed'].includes(row.status),
        requested =
          event.preview_requested_at && (!row || event.preview_requested_at > row.starts_at);
      // A preview may replace a resolved result on screen, never a live draw or its history.
      if (row && row.status !== 'redrawn' && (live || !requested)) {
        const draw = await serialize(row, now, reader);
        return {
          serverTime: now.toISOString(),
          selectedPrizeId: row.prize_id,
          draw: publicOnly ? { ...draw, redrawReason: null, previousDrawId: null } : draw,
        };
      }
      const pending = await reader.pendingRedraw(eventId);
      const available = (await prizesRepository(tx).list(eventId)).filter(
          (prize) => prize.status === 'active' && prize.quantity > prize.awarded_quantity,
        ),
        prize = available.find((item) => item.id === event.preview_prize_id) ?? available[0],
        wheelNames = (
          await reader.pool(
            event,
            prize?.allow_previous_winners ?? false,
            pending ? await reader.ancestors(pending.previous_draw_id) : [],
          )
        ).map((entry) => entry.name);
      return {
        serverTime: now.toISOString(),
        selectedPrizeId: prize?.id ?? null,
        draw: null,
        waiting: {
          eligibleCount: wheelNames.length,
          wheelNames,
          prize: prize
            ? {
                name: prize.name,
                description: prize.description,
                category: prize.category,
                imageUrl: prize.image_data
                  ? `/api/public/events/${event.code}/prizes/${prize.id}/image?v=${prize.version}`
                  : null,
              }
            : null,
        },
      };
    });
  }
  async function publicState(eventId: string) {
    return readState(eventId, true);
  }
  return {
    state,
    publicState,
    selectPrize,
    pool,
    draw,
    requestRedraw,
    confirm,
    claim,
    history,
    snapshot,
    revealDue,
  };
}
