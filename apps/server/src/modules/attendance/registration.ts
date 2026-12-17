import { createHash } from 'node:crypto';
import type { Knex } from 'knex';
import type { RegistrationInput, AttendanceResult, WelcomeFeed } from '@wheel/shared';
import { HttpError } from '../../middleware/errors.js';
import { sanitizeImage } from '../../utils/image.js';
import { audit } from '../../utils/audit.js';
import { lockEvent } from '../events/management.js';
import { attendanceRepository } from './repository.js';
import { eventRepository } from '../events/repository.js';

export async function readWelcomeFeed(
  db: Knex,
  eventId: string,
  cursor?: string,
): Promise<WelcomeFeed> {
  const event = await eventRepository(db).byId(eventId);
  if (!event) throw new HttpError(404, 'This event is unavailable.');
  const repo = attendanceRepository(db);
  const details = { eventName: event.name, eventCode: event.code };
  if (cursor === undefined)
    return {
      ...details,
      cursor: await repo.latestWelcomeSequence(eventId),
      registrations: [],
    };
  const rows = await repo.welcomeRegistrations(eventId, cursor);
  return {
    ...details,
    cursor: rows.at(-1)?.sequence ?? cursor,
    registrations: rows.map((row) => ({
      id: row.id,
      name: row.name,
      photoUrl: row.hasPhoto ? `/api/attendance/${eventId}/${row.participantId}/photo` : null,
    })),
  };
}

const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
export async function registerAttendance(
  db: Knex,
  eventId: string,
  input: RegistrationInput,
  photo: Buffer | undefined,
  actor: string | null,
): Promise<AttendanceResult> {
  if (!actor && !photo) throw new HttpError(400, 'A photo or selfie is required.');
  const image = photo ? await sanitizeImage(photo) : null,
    key = digest(
      JSON.stringify(
        'rosterId' in input
          ? [input.rosterId]
          : [input.name.toLocaleLowerCase('en'), input.department.toLocaleLowerCase('en')],
      ),
    ),
    fingerprint = digest(JSON.stringify([key, photo ? digest(photo) : null, actor]));
  return db.transaction(async (tx) => {
    const event = await lockEvent(tx, eventId),
      repository = attendanceRepository(tx),
      existing = await repository.byRequest(eventId, input.requestId);
    if (existing) {
      if (existing.registration_fingerprint !== fingerprint)
        throw new HttpError(
          409,
          'This registration request belongs to different details. Submit a new registration.',
        );
      if (existing.status !== 'present')
        throw new HttpError(409, 'This attendance was corrected. Please see the event team.');
      return { alreadyCheckedIn: true, checkedInAt: existing.checked_in_at.toISOString() };
    }
    if (event.status !== 'active' || !event.registration_open)
      throw new HttpError(409, 'Registration is closed.');
    if (!actor && !event.self_service_enabled)
      throw new HttpError(409, 'Self-registration is disabled. Please see the event team.');
    let participantId: string;
    if ('rosterId' in input) {
      const person = await repository.rosterEntry(eventId, input.rosterId);
      if (!person)
        throw new HttpError(409, 'This roster entry changed. Search for your name again.');
      if (person.attendanceId)
        throw new HttpError(409, 'Attendance is already recorded. Please see the event team.');
      if (!actor && (!person.name?.trim() || !person.department?.trim()))
        throw new HttpError(
          400,
          'Ask the event team to complete your name and department on the roster before registering.',
        );
      participantId = person.id;
    } else {
      const matches = await repository.duplicate(eventId, input);
      if (
        matches.length > 1 ||
        matches.some((person) => person.attendanceId || person.status !== 'active')
      )
        throw new HttpError(
          409,
          'A registration with this name and department already exists. Please ask the event team to review it.',
        );
      participantId = matches[0]?.id ?? (await repository.createIdentity(eventId, input));
    }
    const record = await repository.insert(
      eventId,
      participantId,
      input.requestId,
      key,
      fingerprint,
      image,
      actor,
    );
    await audit(tx, actor, eventId, 'attendance.checked-in', 'participant', participantId, {
      attendanceId: record.id,
      method: actor ? 'staff_assisted' : 'self_service',
      registration: true,
    });
    return { alreadyCheckedIn: false, checkedInAt: record.checked_in_at.toISOString() };
  });
}
