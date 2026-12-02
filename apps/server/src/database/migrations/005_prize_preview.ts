import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.alterTable('events', (table) => {
    table.uuid('preview_prize_id');
    table.timestamp('preview_requested_at', { useTz: true });
    table
      .foreign(['id', 'preview_prize_id'], 'event_preview_prize_event_fk')
      .references(['event_id', 'id'])
      .inTable('prizes');
  });
}

export async function down(db: Knex) {
  await db.schema.alterTable('events', (table) => {
    table.dropForeign(['id', 'preview_prize_id'], 'event_preview_prize_event_fk');
    table.dropColumns('preview_prize_id', 'preview_requested_at');
  });
}
