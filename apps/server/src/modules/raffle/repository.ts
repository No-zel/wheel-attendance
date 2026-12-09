import type { Knex } from 'knex';
import type { PoolEntry, RaffleDraw, WinnerSummary } from '@wheel/shared';
import type { EventRow } from '../events/repository.js';
export interface DrawRow {
  id: string;
  event_id: string;
  prize_id: string;
  initiated_by: string;
  request_id: string | null;
  status: RaffleDraw['status'];
  starts_at: Date;
  reveal_at: Date;
  completed_at: Date | null;
  previous_draw_id: string | null;
  redraw_reason: string | null;
  prize_snapshot: RaffleDraw['prize'];
  rules_snapshot: {
    presentOnly?: boolean;
    excludePreviousWinners?: boolean;
    eligibleDepartmentId?: string | null;
    allowPreviousWinners?: boolean;
    requireConfirmation?: boolean;
  };
  pool_size: number;
  animation_segments: number;
  animation_target: number;
  prize_image_data: Buffer | null;
  snapshot_sealed: boolean;
}
interface RedrawRequest {
  request_id: string;
  event_id: string;
  prize_id: string;
  previous_draw_id: string;
  actor_id: string;
  reason: string;
  completed_draw_id: string | null;
}
export function eligibilityQuery(
  db: Knex,
  event: EventRow,
  allowPrevious = false,
  exclude: string[] = [],
) {
  const query = db('event_participants as ep')
    .join('participants as p', 'p.id', 'ep.participant_id')
    .leftJoin('departments as d', 'd.id', 'p.department_id')
    .where('ep.event_id', event.id)
    .where('p.status', 'active');
  if (event.present_only)
    query.whereExists(
      db('attendance as a')
        .select('a.id')
        .whereRaw('a.event_id=ep.event_id AND a.participant_id=ep.participant_id')
        .where('a.status', 'present'),
    );
  if (event.exclude_previous_winners && !allowPrevious)
    query.whereNotExists(
      db('raffle_winners as w')
        .select('w.id')
        .whereRaw('w.event_id=ep.event_id AND w.participant_id=ep.participant_id')
        .whereIn('w.status', ['pending', 'confirmed', 'claimed']),
    );
  if (event.eligible_department_id) query.where('p.department_id', event.eligible_department_id);
  if (exclude.length) query.whereNotIn('p.id', exclude);
  return query;
}
export function raffleRepository(db: Knex) {
  return {
    redrawRequest: (id: string) =>
      db<RedrawRequest>('raffle_redraw_requests').where('request_id', id).first(),
    pendingRedraw: (eventId: string) =>
      db<RedrawRequest>('raffle_redraw_requests')
        .where('event_id', eventId)
        .whereNull('completed_draw_id')
        .first(),
    addRedrawRequest: (row: Omit<RedrawRequest, 'completed_draw_id'>) =>
      db('raffle_redraw_requests').insert(row),
    completeRedraw: (requestId: string, drawId: string) =>
      db('raffle_redraw_requests')
        .where('request_id', requestId)
        .update({ completed_draw_id: drawId }),
    poolCount: async (event: EventRow, allowPrevious = false) =>
      Number((await eligibilityQuery(db, event, allowPrevious).count('* as count').first())!.count),
    pool: async (event: EventRow, allowPrevious = false, exclude: string[] = []) =>
      (await eligibilityQuery(db, event, allowPrevious, exclude)
        .select(
          'p.id as participantId',
          db.raw("trim(concat_ws(' ',p.first_name,nullif(p.middle_name,''),p.last_name)) as name"),
          'd.name as department',
          'p.employee_id as employeeId',
        )
        .orderBy('p.id')) as PoolEntry[],
    latest: (eventId: string) =>
      db<DrawRow>('raffle_draws')
        .where('event_id', eventId)
        .orderBy([
          { column: 'starts_at', order: 'desc' },
          { column: 'id', order: 'desc' },
        ])
        .first(),
    get: (id: string) => db<DrawRow>('raffle_draws').where({ id }).first(),
    request: (id: string) => db<DrawRow>('raffle_draws').where('request_id', id).first(),
    history: (eventId: string, page: number) =>
      db<DrawRow>('raffle_draws')
        .where('event_id', eventId)
        .orderBy([
          { column: 'starts_at', order: 'desc' },
          { column: 'id', order: 'desc' },
        ])
        .limit(25)
        .offset((page - 1) * 25),
    historyCount: async (eventId: string) =>
      Number(
        (await db('raffle_draws').where('event_id', eventId).count('* as count').first())!.count,
      ),
    winner: async (drawId: string) =>
      (await db('raffle_winners as w')
        .join('raffle_draw_entries as e', function () {
          this.on('e.draw_id', '=', 'w.draw_id').andOn('e.participant_id', '=', 'w.participant_id');
        })
        .where('w.draw_id', drawId)
        .select(
          'w.id',
          'w.participant_id as participantId',
          'e.display_name as name',
          'e.department_name as department',
          'e.employee_id as employeeId',
          'w.status',
          'w.claimed_at as claimedAt',
          'e.ordinal as segment',
        )
        .first()) as (WinnerSummary & { segment: number }) | undefined,
    wheelNames: async (drawId: string): Promise<string[]> =>
      (
        await db('raffle_draw_entries')
          .where('draw_id', drawId)
          .orderBy('ordinal')
          .select('display_name')
      ).map((entry: { display_name: string }) => entry.display_name),
    winnerRow: (drawId: string) => db('raffle_winners').where('draw_id', drawId).first(),
    entries: (drawId: string) =>
      db('raffle_draw_entries')
        .where('draw_id', drawId)
        .select(
          'ordinal',
          'participant_id as participantId',
          'display_name as name',
          'department_name as department',
          'employee_id as employeeId',
        )
        .orderBy('ordinal'),
    audit: (drawId: string) =>
      db('audit_logs as a')
        .leftJoin('users as u', 'u.id', 'a.actor_id')
        .where({ 'a.entity_type': 'raffle_draw', 'a.entity_id': drawId })
        .select(
          'a.id',
          'a.action',
          'a.reason',
          'a.details',
          'a.created_at as createdAt',
          'u.name as actor',
        )
        .orderBy('a.created_at'),
    ancestors: async (drawId: string): Promise<string[]> => {
      const result = await db.raw(
        'WITH RECURSIVE chain AS (SELECT id,previous_draw_id FROM raffle_draws WHERE id=? UNION ALL SELECT d.id,d.previous_draw_id FROM raffle_draws d JOIN chain c ON d.id=c.previous_draw_id) SELECT w.participant_id FROM chain c JOIN raffle_winners w ON w.draw_id=c.id',
        [drawId],
      );
      return result.rows.map((r: { participant_id: string }) => r.participant_id);
    },
    now: async () => new Date((await db.raw('SELECT clock_timestamp() as now')).rows[0].now),
    selectPrize: (eventId: string, prizeId: string, at: Date) =>
      db('events')
        .where('id', eventId)
        .update({ preview_prize_id: prizeId, preview_requested_at: at }),
    insertDraw: async (values: Record<string, unknown>) =>
      (await db<DrawRow>('raffle_draws').insert(values).returning('*'))[0]!,
    insertEntries: async (draw: DrawRow, pool: PoolEntry[]) => {
      await db('raffle_draw_entries').insert(
        pool.map((p, i) => ({
          draw_id: draw.id,
          event_id: draw.event_id,
          participant_id: p.participantId,
          ordinal: i,
          display_name: p.name,
          department_name: p.department,
          employee_id: p.employeeId,
        })),
      );
    },
    selectWinner: async (draw: DrawRow, participantId: string) => {
      await db('raffle_winners').insert({
        event_id: draw.event_id,
        draw_id: draw.id,
        participant_id: participantId,
      });
    },
    reveal: async (id: string) => {
      await db('raffle_draws').where({ id, status: 'spinning' }).update({ status: 'revealed' });
    },
    confirm: async (id: string, actor: string | null) => {
      await db('raffle_winners')
        .where('draw_id', id)
        .update({ status: 'confirmed', confirmed_by: actor, confirmed_at: db.fn.now() });
      await db('raffle_draws')
        .where({ id })
        .update({ status: 'confirmed', completed_at: db.fn.now() });
    },
    redraw: async (id: string, reason: string) => {
      await db('raffle_draws')
        .where({ id })
        .update({ status: 'redrawn', redraw_reason: reason, completed_at: db.fn.now() });
      await db('raffle_winners').where('draw_id', id).update({ status: 'redrawn' });
    },
    claim: async (id: string, actor: string) => {
      await db('raffle_winners')
        .where('draw_id', id)
        .update({ status: 'claimed', claimed_by: actor, claimed_at: db.fn.now() });
    },
    due: () =>
      db<DrawRow>('raffle_draws')
        .where('status', 'spinning')
        .where('reveal_at', '<=', db.raw('clock_timestamp()'))
        .select('event_id'),
  };
}
