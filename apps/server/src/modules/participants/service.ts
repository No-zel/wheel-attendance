import type { Knex } from 'knex';
import type { ParticipantInput } from '@wheel/shared';
import { HttpError } from '../../middleware/errors.js';
import { audit } from '../../utils/audit.js';
import { assertEditable, assertNoDraw, lockEvent } from '../events/management.js';

export async function departmentId(tx: Knex, name: string): Promise<string | null> {
  if (!name) return null;
  await tx.raw('INSERT INTO departments(name) VALUES (?) ON CONFLICT DO NOTHING', [name]);
  return (await tx('departments').whereRaw('lower(name) = lower(?)', [name]).first()).id;
}
export async function insertParticipant(tx: Knex, eventId: string, input: ParticipantInput) {
  const values = {
    employee_id: input.employeeId,
    first_name: input.firstName,
    middle_name: input.middleName,
    last_name: input.lastName,
    department_id: await departmentId(tx, input.department),
    position: input.position || null,
    status: input.status,
  };
  const [person] = await tx('participants').insert(values).returning('id');
  await tx('event_participants').insert({ event_id: eventId, participant_id: person.id });
  return person.id as string;
}
export async function createParticipant(
  db: Knex,
  actor: string,
  eventId: string,
  input: ParticipantInput,
) {
  return db.transaction(async (tx) => {
    assertEditable(await lockEvent(tx, eventId));
    await assertNoDraw(tx, eventId);
    const id = await insertParticipant(tx, eventId, input);
    await audit(tx, actor, eventId, 'participant.created', 'participant', id, input);
    return id;
  });
}
export async function updateParticipant(
  db: Knex,
  actor: string,
  eventId: string,
  id: string,
  input: ParticipantInput,
  version: number,
) {
  return db.transaction(async (tx) => {
    // Global profiles can belong to multiple events. Lock all affected events in order.
    const assignments = await tx('event_participants')
      .where('participant_id', id)
      .orderBy('event_id');
    if (!assignments.some((a) => a.event_id === eventId))
      throw new HttpError(404, 'Participant not assigned to this event.');
    for (const a of assignments) {
      const event = await lockEvent(tx, a.event_id);
      if (a.event_id === eventId) assertEditable(event);
      await assertNoDraw(tx, a.event_id);
    }
    const existing = await tx('participants').where({ id }).forUpdate().first();
    if (existing.version !== version)
      throw new HttpError(409, 'This participant changed. Reload before saving.');
    await tx('participants')
      .where({ id })
      .update({
        employee_id: input.employeeId,
        first_name: input.firstName,
        middle_name: input.middleName,
        last_name: input.lastName,
        department_id: await departmentId(tx, input.department),
        position: input.position || null,
        status: input.status,
        updated_at: tx.fn.now(),
        version: tx.raw('version + 1'),
      });
    await audit(tx, actor, eventId, 'participant.updated', 'participant', id, {
      before: {
        employeeId: existing.employee_id,
        firstName: existing.first_name,
        middleName: existing.middle_name,
        lastName: existing.last_name,
        departmentId: existing.department_id,
        position: existing.position,
        status: existing.status,
      },
      after: input,
    });
  });
}
export async function assignParticipant(db: Knex, actor: string, eventId: string, id: string) {
  await db.transaction(async (tx) => {
    assertEditable(await lockEvent(tx, eventId));
    await assertNoDraw(tx, eventId);
    if (!(await tx('participants').where({ id }).first()))
      throw new HttpError(404, 'Participant not found.');
    await tx('event_participants').insert({ event_id: eventId, participant_id: id });
    await audit(tx, actor, eventId, 'participant.assigned', 'participant', id);
  });
}
export async function removeAssignment(db: Knex, actor: string, eventId: string, id: string) {
  await db.transaction(async (tx) => {
    assertEditable(await lockEvent(tx, eventId));
    await assertNoDraw(tx, eventId);
    if (
      (await tx('attendance').where({ event_id: eventId, participant_id: id }).first()) ||
      (await tx('raffle_draw_entries').where({ event_id: eventId, participant_id: id }).first())
    )
      throw new HttpError(
        409,
        'This participant has event history. Deactivate the profile instead.',
      );
    const count = await tx('event_participants')
      .where({ event_id: eventId, participant_id: id })
      .delete();
    if (!count) throw new HttpError(404, 'Participant assignment not found.');
    await audit(tx, actor, eventId, 'participant.unassigned', 'participant', id);
  });
}
