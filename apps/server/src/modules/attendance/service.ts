import { createHash, randomBytes } from 'node:crypto';
import type { Knex } from 'knex';
import type { AttendanceResult } from '@wheel/shared';
import { HttpError } from '../../middleware/errors.js';
import { audit } from '../../utils/audit.js';
import { lockEvent, assertEditable, assertNoDraw } from '../events/management.js';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export async function issueCredentials(
  db: Knex,
  actor: string,
  eventId: string,
  participantId: string,
) {
  const credential = randomBytes(12).toString('base64url'),
    qrToken = randomBytes(32).toString('base64url');
  return db.transaction(async (tx) => {
    const event = await lockEvent(tx, eventId);
    assertEditable(event);
    const person = await tx('participants').where('id', participantId).first();
    const count = await tx('event_participants')
      .where({ event_id: eventId, participant_id: participantId })
      .update({
        credential_hash: hash(credential),
        qr_token_hash: hash(qrToken),
        credential_issued_at: tx.fn.now(),
      });
    if (!person || !count) throw new HttpError(404, 'Participant not assigned to this event.');
    await audit(tx, actor, eventId, 'attendance.credentials-rotated', 'participant', participantId);
    return {
      identifier: person.employee_id ?? person.id,
      credential,
      qrToken,
      eventCode: event.code,
    };
  });
}
export interface CheckInInput {
  participantId?: string;
  identifier?: string;
  credential?: string;
  token?: string;
  stationId?: string;
}
export async function checkIn(
  db: Knex,
  eventId: string,
  input: CheckInInput,
  actor: string | null,
): Promise<AttendanceResult> {
  return db.transaction(async (tx) => {
    const event = await lockEvent(tx, eventId);
    if (event.status !== 'active' || !event.registration_open)
      throw new HttpError(409, 'Registration is closed.');
    if (!actor && !event.self_service_enabled)
      throw new HttpError(
        409,
        'Self-service check-in is disabled. Please see the registration team.',
      );
    await assertNoDraw(tx, eventId);
    const query = tx('event_participants as ep')
      .join('participants as p', 'p.id', 'ep.participant_id')
      .where('ep.event_id', eventId);
    if (actor && input.participantId) query.where('p.id', input.participantId);
    else if (input.token) query.where('ep.qr_token_hash', hash(input.token));
    else
      query
        .where((q) =>
          q
            .whereRaw('upper(p.employee_id) = ?', [input.identifier?.toUpperCase() ?? ''])
            .orWhereRaw('p.id::text = ?', [input.identifier ?? '']),
        )
        .where('ep.credential_hash', hash(input.credential ?? ''));
    const person = await query.select('p.id', 'p.status').first();
    if (!person || person.status !== 'active')
      throw new HttpError(
        400,
        actor
          ? 'Participant unavailable for this event.'
          : 'Unable to verify those check-in details. Please see the registration team.',
      );
    if (actor) {
      const station = await tx('stations')
        .where({ id: input.stationId, event_id: eventId, active: true })
        .first();
      if (!station) throw new HttpError(400, 'Select an active registration station.');
    }
    const existing = await tx('attendance')
      .where({ event_id: eventId, participant_id: person.id })
      .forUpdate()
      .first();
    if (existing?.status === 'present')
      return { alreadyCheckedIn: true, checkedInAt: existing.checked_in_at.toISOString() };
    if (existing?.status === 'voided')
      throw new HttpError(
        409,
        'This attendance was corrected. Ask an administrator to review the record.',
      );
    const [record] = await tx('attendance')
      .insert({
        event_id: eventId,
        participant_id: person.id,
        method: actor ? 'staff_assisted' : 'self_service',
        station_id: actor ? input.stationId : null,
        recorded_by: actor,
      })
      .returning(['id', 'checked_in_at']);
    await audit(tx, actor, eventId, 'attendance.checked-in', 'participant', person.id, {
      attendanceId: record.id,
      method: actor ? 'staff_assisted' : 'self_service',
      stationId: input.stationId ?? null,
    });
    return { alreadyCheckedIn: false, checkedInAt: record.checked_in_at.toISOString() };
  });
}
export async function correctAttendance(
  db: Knex,
  actor: string,
  eventId: string,
  participantId: string,
  status: 'present' | 'voided',
  reason: string,
  version: number,
) {
  return db.transaction(async (tx) => {
    assertEditable(await lockEvent(tx, eventId));
    await assertNoDraw(tx, eventId);
    const existing = await tx('attendance')
      .where({ event_id: eventId, participant_id: participantId })
      .forUpdate()
      .first();
    if (!existing)
      throw new HttpError(
        404,
        'No attendance record exists. Use staff check-in for a first arrival.',
      );
    if (existing.version !== version)
      throw new HttpError(409, 'Attendance changed. Reload the history before correcting it.');
    if (existing.status === status) throw new HttpError(409, 'Attendance already has this status.');
    await tx('attendance')
      .where('id', existing.id)
      .update({ status, updated_at: tx.fn.now(), version: tx.raw('version + 1') });
    await audit(
      tx,
      actor,
      eventId,
      'attendance.corrected',
      'participant',
      participantId,
      { attendanceId: existing.id, before: existing.status, after: status },
      reason,
    );
  });
}
