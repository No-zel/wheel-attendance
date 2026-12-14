import type { Knex } from 'knex';
import type { PrizeInput, PrizeSummary } from '@wheel/shared';
export interface PrizeRow {
  spin_duration_ms: number;
  id: string;
  event_id: string;
  name: string;
  description: string;
  category: PrizeInput['category'];
  quantity: number;
  draw_order: number;
  allow_previous_winners: boolean;
  status: 'active' | 'inactive';
  version: number;
  awarded_quantity: number;
  image_data: Buffer | null;
  claimed?: number;
}
export const prizeSummary = (p: PrizeRow): PrizeSummary => ({
  spinDurationMs: p.spin_duration_ms,
  id: p.id,
  eventId: p.event_id,
  name: p.name,
  description: p.description,
  category: p.category,
  quantity: p.quantity,
  drawOrder: p.draw_order,
  allowPreviousWinners: p.allow_previous_winners,
  status: p.status,
  version: p.version,
  awarded: p.awarded_quantity,
  remaining: p.quantity - p.awarded_quantity,
  claimed: Number(p.claimed ?? 0),
  imageUrl: p.image_data ? `/api/prizes/${p.id}/image?v=${p.version}` : null,
});
export function prizesRepository(db: Knex) {
  return {
    list: (eventId: string) =>
      db<PrizeRow>('prizes as p')
        .where('p.event_id', eventId)
        .select(
          'p.*',
          db.raw(
            "(select count(*)::integer from raffle_winners w join raffle_draws d on d.id=w.draw_id where d.prize_id=p.id and w.status='claimed') as claimed",
          ),
        )
        .orderBy(['p.draw_order', 'p.name', 'p.id']),
    get: (id: string) => db<PrizeRow>('prizes').where({ id }).first(),
    lock: (tx: Knex, id: string, eventId: string) =>
      tx<PrizeRow>('prizes').where({ id, event_id: eventId }).forUpdate().first(),
    save: async (tx: Knex, eventId: string, input: PrizeInput, id?: string) => {
      const values = {
        spin_duration_ms: input.spinDurationMs,
        name: input.name,
        description: input.description,
        category: input.category,
        quantity: input.quantity,
        draw_order: input.drawOrder,
        allow_previous_winners: input.allowPreviousWinners,
        status: input.status,
      };
      return id
        ? (
            await tx<PrizeRow>('prizes')
              .where({ id })
              .update({ ...values, version: tx.raw('version + 1') })
              .returning('*')
          )[0]!
        : (
            await tx<PrizeRow>('prizes')
              .insert({ ...values, event_id: eventId })
              .returning('*')
          )[0]!;
    },
    image: async (tx: Knex, id: string, image: Buffer | null) => {
      await tx('prizes')
        .where({ id })
        .update({ image_data: image, version: tx.raw('version + 1') });
    },
  };
}
