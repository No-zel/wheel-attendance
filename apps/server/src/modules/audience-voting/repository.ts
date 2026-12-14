import type { Knex } from 'knex';
import type { AudienceCommand, AudienceNomineeCandidate, AudienceWinner } from '@wheel/shared';
export type Nomination = string | { name: string; participantId: string; hasPhoto: boolean };
export const nominationName = (nomination: Nomination) =>
  typeof nomination === 'string' ? nomination : nomination.name;
export interface PollRow {
  event_id: string;
  status: 'draft' | 'open' | 'closed';
  reveal_phase: 'hidden' | 'teasing' | 'revealed';
  version: number;
  results: AudienceWinner[];
  nominations: Nomination[];
  revealed_at: Date | null;
}
interface VoteRow {
  event_id: string;
  participant_id: string;
  contestant: number;
  request_id: string;
}
interface ActionRow {
  event_id: string;
  request_id: string;
  actor_id: string;
  input: AudienceCommand;
  version: number;
}
export function audienceRepository(db: Knex) {
  const name =
    "trim(regexp_replace(concat_ws(' ', p.first_name, nullif(p.middle_name, ''), p.last_name), '[[:space:]]+', ' ', 'g'))";
  const roster = (eventId: string) =>
    db('event_participants as ep')
      .join('participants as p', 'p.id', 'ep.participant_id')
      .where({ 'ep.event_id': eventId, 'p.status': 'active' });
  const escaped = (query: string) => query.replace(/[\\%_]/g, '\\$&');
  return {
    employees: (eventId: string, query: string) =>
      roster(eventId)
        .whereRaw(`${name} ILIKE ? ESCAPE '\\'`, [`${escaped(query)}%`])
        .distinct<{ name: string }[]>(db.raw(`${name} AS name`))
        .orderBy('name')
        .limit(8),
    employeeByName: (eventId: string, employeeName: string) =>
      roster(eventId)
        .whereRaw(`lower(${name}) = lower(?)`, [employeeName])
        .select<{ id: string }[]>('p.id')
        .limit(2),
    candidates: (eventId: string, query: string) =>
      roster(eventId)
        .leftJoin('departments as d', 'd.id', 'p.department_id')
        .whereRaw(`${name} ILIKE ? ESCAPE '\\'`, [`%${escaped(query)}%`])
        .select<AudienceNomineeCandidate[]>(
          'p.id',
          'd.name as department',
          db.raw(`${name} AS name`),
        )
        .orderBy('name')
        .orderBy('p.id')
        .limit(12),
    nominee: (eventId: string, participantId: string) =>
      roster(eventId)
        .where('p.id', participantId)
        .select<{ name: string }[]>(db.raw(`${name} AS name`))
        .first(),
    activeNominees: (eventId: string, participantIds: string[]) =>
      roster(eventId).whereIn('p.id', participantIds).select('p.id'),
    publishPhotos: async (eventId: string, participantIds: string[]) => {
      const photos = db('attendance')
        .select('event_id', 'participant_id', 'photo_data')
        .where({ event_id: eventId, status: 'present' })
        .whereIn('participant_id', participantIds)
        .whereNotNull('photo_data');
      const result = await db.raw(
        'INSERT INTO judging_audience_nominee_photos (event_id, participant_id, photo_data) ? RETURNING participant_id',
        [photos],
      );
      return new Set<string>(
        result.rows.map((row: { participant_id: string }) => row.participant_id),
      );
    },
    nomineePhoto: (eventId: string, participantId: string) =>
      db<{ event_id: string; participant_id: string; photo_data: Buffer }>(
        'judging_audience_nominee_photos',
      )
        .where({ event_id: eventId, participant_id: participantId })
        .select('photo_data')
        .first(),
    poll: (eventId: string) =>
      db<PollRow>('judging_audience_polls').where('event_id', eventId).first(),
    savePoll: (row: PollRow) =>
      db('judging_audience_polls')
        .insert({
          ...row,
          results: JSON.stringify(row.results),
          nominations: JSON.stringify(row.nominations),
        })
        .onConflict('event_id')
        .merge(),
    action: (id: string) =>
      db<ActionRow>('judging_audience_actions').where('request_id', id).first(),
    addAction: (row: ActionRow) =>
      db('judging_audience_actions').insert({ ...row, input: JSON.stringify(row.input) }),
    vote: (eventId: string, participantId: string) =>
      db<VoteRow>('judging_audience_votes')
        .where({ event_id: eventId, participant_id: participantId })
        .first(),
    voteRequest: (id: string) =>
      db<VoteRow>('judging_audience_votes').where('request_id', id).first(),
    addVote: (row: VoteRow) => db('judging_audience_votes').insert(row),
    count: async (eventId: string) =>
      Number(
        (await db('judging_audience_votes').where('event_id', eventId).count('* as count').first())
          ?.count ?? 0,
      ),
    totals: async (eventId: string) =>
      (
        await db('judging_audience_votes')
          .where('event_id', eventId)
          .select('contestant')
          .count('* as votes')
          .groupBy('contestant')
      ).map((r) => ({ contestant: Number(r.contestant), votes: Number(r.votes) })),
    display: (eventId: string) =>
      db('judging_contests')
        .where('event_id', eventId)
        .update({ audience_display: true, reveal_version: db.raw('reveal_version + 1') }),
    now: async (): Promise<Date> => (await db.raw('select clock_timestamp() as now')).rows[0].now,
  };
}
