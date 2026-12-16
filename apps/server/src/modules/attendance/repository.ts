import type { Knex } from 'knex';
import type { ManualRegistrationInput, RegistrationRosterMatch } from '@wheel/shared';

export function attendanceRepository(db: Knex) {
  const fullName = "trim(concat_ws(' ', p.first_name, nullif(p.middle_name,''), p.last_name))";
  const normalizedName = `trim(regexp_replace(${fullName}, '[[:space:]]+', ' ', 'g'))`;
  const roster = (eventId: string) =>
    db('event_participants as ep')
      .join('participants as p', 'p.id', 'ep.participant_id')
      .where({ 'ep.event_id': eventId, 'p.status': 'active' });
  return {
    departments: () => db('departments').select('id', 'name').orderBy('name'),
    byRequest: (eventId: string, requestId: string) =>
      db('attendance')
        .where({ event_id: eventId, registration_request_id: requestId })
        .select('checked_in_at', 'status', 'registration_fingerprint')
        .first(),
    rosterMatches: (eventId: string, name: string) =>
      roster(eventId)
        .leftJoin('departments as d', 'd.id', 'p.department_id')
        .whereRaw(`${normalizedName} ILIKE ? ESCAPE '\\'`, [`%${name.replace(/[\\%_]/g, '\\$&')}%`])
        .select<RegistrationRosterMatch[]>(
          'p.id',
          db.raw(`${normalizedName} AS name`),
          'd.name as department',
        )
        .orderBy(['name', 'department', 'p.id'])
        .limit(8),
    rosterEntry: (eventId: string, participantId: string) =>
      roster(eventId)
        .leftJoin('departments as d', 'd.id', 'p.department_id')
        .leftJoin('attendance as a', function () {
          this.on('a.event_id', '=', 'ep.event_id').andOn(
            'a.participant_id',
            '=',
            'ep.participant_id',
          );
        })
        .where('p.id', participantId)
        .select(
          'p.id',
          'a.id as attendanceId',
          db.raw(`${normalizedName} AS name`),
          'd.name as department',
        )
        .first(),
    duplicate: (eventId: string, input: ManualRegistrationInput) =>
      db('event_participants as ep')
        .join('participants as p', 'p.id', 'ep.participant_id')
        .leftJoin('departments as d', 'd.id', 'p.department_id')
        .leftJoin('attendance as a', function () {
          this.on('a.event_id', '=', 'ep.event_id').andOn(
            'a.participant_id',
            '=',
            'ep.participant_id',
          );
        })
        .where('ep.event_id', eventId)
        .whereRaw(`lower(regexp_replace(${fullName}, '[[:space:]]+', ' ', 'g')) = lower(?)`, [
          input.name,
        ])
        .whereRaw('lower(d.name) = lower(?)', [input.department])
        .select('p.id', 'p.status', 'a.id as attendanceId')
        .limit(2),
    createIdentity: async (eventId: string, input: ManualRegistrationInput) => {
      await db.raw('INSERT INTO departments(name) VALUES (?) ON CONFLICT DO NOTHING', [
        input.department,
      ]);
      const department = await db('departments')
        .whereRaw('lower(name) = lower(?)', [input.department])
        .first();
      // Full names are retained intact; no assumptions about surname or name order.
      const [person] = await db('participants')
        .insert({ first_name: input.name, last_name: '', department_id: department.id })
        .returning('id');
      await db('event_participants').insert({ event_id: eventId, participant_id: person.id });
      return person.id as string;
    },
    insert: async (
      eventId: string,
      participantId: string,
      requestId: string,
      key: string,
      fingerprint: string,
      photo: Buffer | null,
      actor: string | null,
    ) =>
      (
        await db('attendance')
          .insert({
            event_id: eventId,
            participant_id: participantId,
            method: actor ? 'staff_assisted' : 'self_service',
            recorded_by: actor,
            photo_data: photo,
            registration_request_id: requestId,
            registration_key: key,
            registration_fingerprint: fingerprint,
            welcome_sequence: db.raw("nextval('attendance_welcome_sequence')"),
          })
          .returning(['id', 'checked_in_at'])
      )[0],
    photo: (eventId: string, participantId: string) =>
      db('attendance')
        .where({ event_id: eventId, participant_id: participantId })
        .select('photo_data')
        .first(),
    latestWelcomeSequence: async (eventId: string): Promise<string> => {
      const latest = await db('attendance')
        .where({ event_id: eventId })
        .whereNotNull('welcome_sequence')
        .orderBy('welcome_sequence', 'desc')
        .select<{ welcome_sequence: string }[]>('welcome_sequence')
        .first();
      return latest?.welcome_sequence ?? '0';
    },
    welcomeRegistrations: (eventId: string, cursor: string) =>
      db('attendance as a')
        .join('participants as p', 'p.id', 'a.participant_id')
        .where({ 'a.event_id': eventId, 'a.status': 'present' })
        .where('a.welcome_sequence', '>', cursor)
        .select<
          { id: string; participantId: string; name: string; hasPhoto: boolean; sequence: string }[]
        >(
          'a.id',
          'a.participant_id as participantId',
          db.raw(`${fullName} AS name`),
          db.raw('a.photo_data IS NOT NULL AS "hasPhoto"'),
          'a.welcome_sequence as sequence',
        )
        .orderBy('a.welcome_sequence')
        .limit(50),
    list: async (
      eventId: string,
      search: string,
      department: string,
      status: string,
      page: number,
    ) => {
      const query = db('attendance as a')
        .join('participants as p', 'p.id', 'a.participant_id')
        .join('event_participants as ep', function () {
          this.on('ep.event_id', '=', 'a.event_id').andOn(
            'ep.participant_id',
            '=',
            'a.participant_id',
          );
        })
        .leftJoin('departments as d', 'd.id', 'p.department_id')
        .where('a.event_id', eventId);
      if (search)
        query.whereRaw(`${fullName} ILIKE ? ESCAPE '\\'`, [
          `%${search.replace(/[\\%_]/g, '\\$&')}%`,
        ]);
      if (department) query.where('d.name', department);
      if (status !== 'all') query.where('a.status', status);
      const count = await query.clone().count('* as count').first();
      const rows = await query
        .select(
          'p.id',
          'a.id as attendanceId',
          db.raw(`${fullName} as name`),
          'd.name as department',
          'ep.group_name as group',
          'a.checked_in_at as checkedInAt',
          'a.status',
          'a.method',
          db.raw('a.photo_data IS NOT NULL as "hasPhoto"'),
        )
        .orderBy('a.checked_in_at', 'desc')
        .orderBy('a.id')
        .limit(25)
        .offset((page - 1) * 25);
      return {
        items: rows.map((row) => ({
          id: row.id,
          attendanceId: row.attendanceId,
          name: row.name,
          department: row.department,
          group: row.group,
          checkedInAt: row.checkedInAt.toISOString(),
          status: row.status,
          method: row.method,
          photoUrl: row.hasPhoto ? `/api/attendance/${eventId}/${row.id}/photo` : null,
        })),
        total: Number(count?.count ?? 0),
        page,
        pageSize: 25,
      };
    },
  };
}
