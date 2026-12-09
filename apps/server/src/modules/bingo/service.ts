import { randomInt, randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import { bingoCommandSchema, type BingoCommand, type BingoState } from '@wheel/shared';
import { isDeepStrictEqual } from 'node:util';
import { lockEvent } from '../events/management.js';
import { eventRepository } from '../events/repository.js';
import { HttpError } from '../../middleware/errors.js';
import { audit } from '../../utils/audit.js';
import { bingoRepository } from './repository.js';

export function bingoService(db: Knex) {
  async function state(eventId: string, publicRead = false): Promise<BingoState> {
    return db.transaction(async (tx) => {
      await tx.raw('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const event = await eventRepository(tx).byId(eventId);
      if (!event || (publicRead && event.status !== 'active'))
        throw new HttpError(404, 'This event is unavailable.');
      const repo = bingoRepository(tx),
        round = await repo.round(eventId);
      return {
        version: await repo.version(eventId),
        round: round ? { id: round.id, number: round.number, pattern: round.pattern } : null,
        calls: round
          ? (await repo.calls(round.id)).map((call) => ({
              number: call.number,
              calledAt: call.created_at.toISOString(),
            }))
          : [],
        winners: (await repo.winners(eventId)).map((winner) => ({
          id: winner.id,
          name: winner.name,
          cardLabel: winner.card_label,
          roundNumber: winner.roundNumber,
          pattern: winner.pattern.name,
          calledAt: winner.created_at.toISOString(),
          lastBall: winner.last_ball,
        })),
      };
    });
  }
  async function execute(eventId: string, actor: string, raw: BingoCommand) {
    const input = bingoCommandSchema.parse(raw);
    await db.transaction(async (tx) => {
      const event = await lockEvent(tx, eventId),
        repo = bingoRepository(tx);
      const existing = await repo.request(input.requestId);
      if (existing) {
        if (
          existing.event_id !== eventId ||
          existing.actor_id !== actor ||
          !isDeepStrictEqual(existing.input, input)
        )
          throw new HttpError(409, 'This request key belongs to another action.');
        return;
      }
      if (event.status !== 'active') throw new HttpError(409, 'Activate this event to run Bingo.');
      const version = await repo.version(eventId);
      if (version !== input.version)
        throw new HttpError(409, 'Bingo changed. Review the latest state and try again.');
      const round = await repo.round(eventId);
      if (input.type === 'round') {
        await repo.addRound({
          id: randomUUID(),
          event_id: eventId,
          number: (round?.number ?? 0) + 1,
          pattern: input.pattern,
        });
      } else {
        if (!round) throw new HttpError(409, 'Start a Bingo round first.');
        const calls = await repo.calls(round.id);
        if (input.type === 'call') {
          const used = new Set(calls.map((call) => call.number));
          const available = Array.from({ length: 75 }, (_, i) => i + 1).filter((n) => !used.has(n));
          if (!available.length)
            throw new HttpError(409, 'All 75 numbers have been called. Start a new round.');
          if (input.number !== undefined && used.has(input.number))
            throw new HttpError(409, 'This number has already been called.');
          await repo.addCall({
            id: randomUUID(),
            round_id: round.id,
            number: input.number ?? available[randomInt(available.length)]!,
            ordinal: await repo.nextOrdinal(round.id),
          });
        } else if (input.type === 'undo') {
          const latest = calls.at(-1);
          if (!latest) throw new HttpError(409, 'There are no calls to undo in this round.');
          if (await repo.hasWinner(round.id, latest.number))
            throw new HttpError(409, 'Cannot undo a call with a recorded winner.');
          await repo.reverseCall(latest.id);
        } else {
          if (!calls.length) throw new HttpError(409, 'Call a number before recording a winner.');
          await repo.addWinner({
            id: randomUUID(),
            round_id: round.id,
            name: input.name,
            card_label: input.cardLabel,
            last_ball: calls.at(-1)!.number,
          });
        }
      }
      await repo.addAction({
        request_id: input.requestId,
        event_id: eventId,
        actor_id: actor,
        input,
        version: version + 1,
      });
      await audit(tx, actor, eventId, `bingo.${input.type}`, 'event', eventId);
    });
    return state(eventId);
  }
  return { state, execute };
}
