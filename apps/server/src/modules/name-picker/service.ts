import { randomInt, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Knex } from 'knex';
import {
  SPIN_DURATION_MS,
  WHEEL_SETTLE_MS,
  parsePickerNames,
  namePickerListSchema,
  type NamePickerAdminState,
  type NamePickerState,
  type NamePickerDecision,
} from '@wheel/shared';
import type { z } from 'zod';
import { lockEvent, assertEditable } from '../events/management.js';
import { eventRepository } from '../events/repository.js';
import { HttpError } from '../../middleware/errors.js';
import { audit } from '../../utils/audit.js';
import { namePickerRepository, type PickerListRow } from './repository.js';

export function namePickerService(db: Knex) {
  function remaining(list: PickerListRow | undefined, removed: string[]) {
    if (!list) return [];
    const picked = new Set(removed);
    return list.names.filter((name) => !picked.has(name));
  }
  async function read(
    eventId: string,
    admin: boolean,
  ): Promise<NamePickerState | NamePickerAdminState> {
    return db.transaction(async (tx) => {
      await tx.raw('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const event = await eventRepository(tx).byId(eventId);
      if (!event || (!admin && event.status !== 'active'))
        throw new HttpError(404, 'This event is unavailable.');
      const repo = namePickerRepository(tx),
        list = await repo.list(eventId),
        draws = list ? await repo.draws(eventId, list.list_id) : [],
        latest = draws[0],
        now = await repo.now(),
        revealed = latest && latest.reveal_at <= now;
      const state: NamePickerState = {
        serverTime: now.toISOString(),
        title: list?.title ?? 'Name Picker',
        // Never disclose a pending pick through a changed roster.
        names:
          latest && !revealed
            ? latest.names
            : remaining(list, list ? await repo.removed(eventId, list.list_id) : []),
        draw: latest
          ? {
              id: latest.id,
              startsAt: latest.starts_at.toISOString(),
              revealAt: latest.reveal_at.toISOString(),
              wheelNames: latest.names,
              targetSegment: latest.animation_target,
              winner: revealed
                ? { name: latest.names[latest.winner_ordinal]!, segment: latest.winner_ordinal }
                : null,
            }
          : null,
      };
      if (!admin) return state;
      return {
        ...state,
        list: {
          names: list?.names ?? [],
          removePicked: list?.remove_picked ?? true,
          version: list?.version ?? 0,
          spinDurationMs: list?.spin_duration_ms ?? SPIN_DURATION_MS,
        },
        history: (await repo.history(eventId, now)).map((draw) => ({
          id: draw.id,
          name: draw.names[draw.winner_ordinal]!,
          pickedAt: draw.reveal_at.toISOString(),
        })),
      };
    });
  }
  async function save(eventId: string, actor: string, input: z.infer<typeof namePickerListSchema>) {
    await db.transaction(async (tx) => {
      const event = await lockEvent(tx, eventId);
      assertEditable(event);
      const repo = namePickerRepository(tx),
        latest = await repo.latest(eventId),
        now = await repo.now(),
        list = await repo.list(eventId);
      if (latest && latest.reveal_at > now)
        throw new HttpError(409, 'Wait for the current pick to finish.');
      if ((list?.version ?? 0) !== input.version)
        throw new HttpError(409, 'The name list changed. Reload it before saving.');
      const { names } = namePickerListSchema.parse({
        ...input,
        names: parsePickerNames(input.names.join('\n')),
      });
      await repo.save({
        event_id: eventId,
        list_id: randomUUID(),
        title: input.title,
        spin_duration_ms: input.spinDurationMs,
        names,
        remove_picked: input.removePicked,
        version: (list?.version ?? 0) + 1,
      });
      await audit(tx, actor, eventId, 'name-picker.list-saved', 'event', eventId, {
        title: input.title,
        count: names.length,
        removePicked: input.removePicked,
        spinDurationMs: input.spinDurationMs,
      });
    });
    return read(eventId, true);
  }
  async function pick(
    eventId: string,
    actor: string,
    requestId: string,
    version: number,
    decision?: NamePickerDecision,
  ) {
    await db.transaction(async (tx) => {
      const event = await lockEvent(tx, eventId),
        repo = namePickerRepository(tx),
        existing = await repo.request(requestId);
      if (existing) {
        if (
          existing.event_id !== eventId ||
          existing.initiated_by !== actor ||
          existing.list_version !== version ||
          !isDeepStrictEqual(existing.pick_decision, decision ?? null)
        )
          throw new HttpError(409, 'This request key belongs to a different pick.');
        return;
      }
      if (event.status !== 'active')
        throw new HttpError(409, 'Activate this event before picking a name.');
      const now = await repo.now(),
        latest = await repo.latest(eventId),
        list = await repo.list(eventId);
      if (latest && latest.reveal_at > now)
        throw new HttpError(409, 'Wait for the current pick to finish.');
      if (!list || list.version !== version)
        throw new HttpError(409, 'Reload and save your name list before picking.');
      const previous = latest?.list_id === list.list_id ? latest : undefined;
      if (decision && decision.drawId !== previous?.id)
        throw new HttpError(409, 'The previous pick changed. Review the latest result.');
      if (previous && list.remove_picked && !decision)
        throw new HttpError(
          409,
          'Choose whether to remove the previous picked name before rolling again.',
        );
      if (decision?.remove && previous) {
        await repo.remove(previous.id);
        await audit(
          tx,
          actor,
          eventId,
          'name-picker.name-removed',
          'name_picker_draw',
          previous.id,
        );
      }
      const names = remaining(list, await repo.removed(eventId, list.list_id));
      if (!names.length)
        throw new HttpError(409, 'Every name has been picked. Save the list to start a new round.');
      const id = randomUUID(),
        startsAt = now;
      await repo.insert({
        id,
        event_id: eventId,
        list_id: list.list_id,
        initiated_by: actor,
        request_id: requestId,
        pick_decision: decision ?? null,
        list_version: version,
        names,
        winner_ordinal: randomInt(names.length),
        animation_target: randomInt(names.length),
        starts_at: startsAt,
        // The shared wheel uses the remaining time to brake onto the verified name.
        reveal_at: new Date(startsAt.getTime() + list.spin_duration_ms - WHEEL_SETTLE_MS),
      });
      await audit(tx, actor, eventId, 'name-picker.started', 'name_picker_draw', id, {
        count: names.length,
      });
    });
    return read(eventId, true);
  }
  return {
    state: (id: string) => read(id, true),
    publicState: (id: string) => read(id, false),
    save,
    pick,
  };
}
