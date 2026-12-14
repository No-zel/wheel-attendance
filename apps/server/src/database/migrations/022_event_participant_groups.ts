import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.alterTable('event_participants', (table) => {
    table.string('group_name', 100);
  });
}

export async function down(db: Knex) {
  await db.schema.alterTable('event_participants', (table) => {
    table.dropColumn('group_name');
  });
}
