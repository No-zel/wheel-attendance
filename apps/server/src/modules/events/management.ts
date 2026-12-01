import type { Knex } from 'knex';
import type { EventInput } from '@wheel/shared';
import { HttpError } from '../../middleware/errors.js';
import { audit } from '../../utils/audit.js';
import { eventSummary, type EventRow } from './repository.js';

export async function lockEvent(tx: Knex, id: string) {
  const event = await tx<EventRow>('events').where({ id }).forUpdate().first();
  if (!event) throw new HttpError(404, 'Event not found.');
  return event;
}
export function assertEditable(event: EventRow) {
  if (event.status === 'archived') throw new HttpError(409, 'Archived events are read only.');
}
export async function assertNoDraw(tx: Knex, eventId: string) {
  if (
    await tx('raffle_draws')
      .where('event_id', eventId)
      .whereIn('status', ['spinning', 'revealed'])
      .first()
  )
    throw new HttpError(409, 'This event has a draw in progress. Finish it before making changes.');
}
const eventValues = (input: EventInput) => ({
  code: input.code,
  name: input.name,
  starts_at: input.startsAt,
  venue: input.venue,
  description: input.description,
  theme: input.theme,
  registration_open: input.registrationOpen,
  self_service_enabled: input.selfServiceEnabled,
  present_only: input.presentOnly,
  exclude_previous_winners: input.excludePreviousWinners,
  eligible_department_id: input.eligibleDepartmentId,
  require_confirmation: input.requireConfirmation,
  spin_duration_ms: input.spinDurationMs,
});
export async function saveEvent(
  db: Knex,
  actor: string,
  input: EventInput,
  id?: string,
  version?: number,
) {
  return db.transaction(async (tx) => {
    if (
      input.eligibleDepartmentId &&
      !(await tx('departments').where('id', input.eligibleDepartmentId).first())
    )
      throw new HttpError(400, 'Select an existing department.');
    if (id) {
      const existing = await lockEvent(tx, id);
      assertEditable(existing);
      await assertNoDraw(tx, id);
      if (existing.version !== version)
        throw new HttpError(409, 'This event changed. Reload before saving.');
      if (existing.code !== input.code && (await tx('attendance').where('event_id', id).first()))
        throw new HttpError(409, 'The event code cannot change after check-in begins.');
    }
    const values = eventValues(input);
    const [row] = id
      ? await tx('events')
          .where({ id })
          .update({ ...values, updated_at: tx.fn.now(), version: tx.raw('version + 1') })
          .returning('*')
      : await tx('events').insert(values).returning('*');
    await audit(tx, actor, row.id, id ? 'event.updated' : 'event.created', 'event', row.id, {
      ...input,
    });
    return eventSummary(row);
  });
}
export async function changeEventStatus(
  db: Knex,
  actor: string,
  id: string,
  status: 'active' | 'archived',
) {
  return db.transaction(async (tx) => {
    await tx.raw("SELECT pg_advisory_xact_lock(hashtext('wheel.event.activation'))");
    await tx('events')
      .where((q) => q.where('id', id).orWhere('status', 'active'))
      .orderBy('id')
      .forUpdate()
      .select('id');
    const event = await lockEvent(tx, id);
    assertEditable(event);
    await assertNoDraw(tx, id);
    if (status === 'active') {
      const previous = await tx('events')
        .where('status', 'active')
        .whereNot('id', id)
        .forUpdate()
        .first();
      if (previous) {
        await assertNoDraw(tx, previous.id);
        await tx('events')
          .where('id', previous.id)
          .update({
            status: 'draft',
            registration_open: false,
            version: tx.raw('version + 1'),
            updated_at: tx.fn.now(),
          });
        await audit(tx, actor, previous.id, 'event.deactivated', 'event', previous.id);
      }
    }
    await tx('events')
      .where({ id })
      .update({
        status,
        registration_open: false,
        version: tx.raw('version + 1'),
        updated_at: tx.fn.now(),
      });
    await audit(
      tx,
      actor,
      id,
      `event.${status === 'active' ? 'activated' : 'archived'}`,
      'event',
      id,
    );
    return eventSummary((await tx<EventRow>('events').where({ id }).first())!);
  });
}
