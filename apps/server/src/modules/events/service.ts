import type { Knex } from 'knex';
import type { Overview } from '@wheel/shared';
import { eventRepository, eventSummary } from './repository.js';
import { eligibilityQuery } from '../raffle/repository.js';

export async function getOverview(db: Knex): Promise<Overview> {
  return db.transaction(async (tx) => {
    await tx.raw('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const event = await eventRepository(tx).active();
    const empty: Overview = {
      event: null,
      stats: { participants: 0, present: 0, absent: 0, eligible: 0, prizes: 0, claimed: 0 },
      recentAttendance: [],
      recentWinners: [],
      departments: [],
    };
    if (!event) return empty;
    const assigned = tx('event_participants as ep')
      .join('participants as p', 'p.id', 'ep.participant_id')
      .where('ep.event_id', event.id);
    const total = Number(
      (await assigned.clone().count<{ count: string }[]>('* as count'))[0]!.count,
    );
    const present = Number(
      (
        await tx('attendance')
          .where({ event_id: event.id, status: 'present' })
          .count<{ count: string }[]>('* as count')
      )[0]!.count,
    );
    const eligibleQuery = eligibilityQuery(tx, event);
    const eligible = Number(
      (await eligibleQuery.count<{ count: string }[]>('* as count'))[0]!.count,
    );
    const prizes = Number(
      (
        await tx('prizes')
          .where({ event_id: event.id, status: 'active' })
          .sum<{ sum: string | null }[]>('quantity as sum')
      )[0]!.sum ?? 0,
    );
    const claimed = Number(
      (
        await tx('raffle_winners')
          .where({ event_id: event.id, status: 'claimed' })
          .count<{ count: string }[]>('* as count')
      )[0]!.count,
    );
    const recentAttendance = await tx('attendance as a')
      .join('participants as p', 'p.id', 'a.participant_id')
      .leftJoin('departments as d', 'd.id', 'p.department_id')
      .leftJoin('stations as s', 's.id', 'a.station_id')
      .where({ 'a.event_id': event.id, 'a.status': 'present' })
      .select(
        'a.id',
        tx.raw("p.first_name || ' ' || p.last_name as name"),
        'd.name as department',
        'a.checked_in_at as checkedInAt',
        'a.method',
        's.name as station',
      )
      .orderBy('a.checked_in_at', 'desc')
      .limit(6);
    const recentWinners = await tx('raffle_winners as w')
      .join('raffle_draws as r', 'r.id', 'w.draw_id')
      .join('prizes as pr', 'pr.id', 'r.prize_id')
      .join('raffle_draw_entries as entry', function () {
        this.on('entry.draw_id', '=', 'w.draw_id').andOn(
          'entry.participant_id',
          '=',
          'w.participant_id',
        );
      })
      .where('w.event_id', event.id)
      .whereIn('w.status', ['confirmed', 'claimed'])
      .select('w.id', 'entry.display_name as name', 'pr.name as prize', 'w.status')
      .orderBy('w.created_at', 'desc')
      .limit(4);
    const departments = await assigned
      .clone()
      .leftJoin('departments as d', 'd.id', 'p.department_id')
      .leftJoin('attendance as a', function () {
        this.on('a.event_id', '=', 'ep.event_id').andOn(
          'a.participant_id',
          '=',
          'ep.participant_id',
        );
      })
      .select(
        tx.raw("coalesce(d.name, 'Guests') as name"),
        tx.raw('count(*)::integer as total'),
        tx.raw("count(*) filter (where a.status = 'present')::integer as present"),
      )
      .groupBy('d.name')
      .orderBy('d.name');
    return {
      event: eventSummary(event),
      stats: {
        participants: Number(total),
        present: Number(present),
        absent: Number(total) - Number(present),
        eligible: Number(eligible),
        prizes: Number(prizes ?? 0),
        claimed: Number(claimed),
      },
      recentAttendance,
      recentWinners,
      departments,
    };
  });
}
