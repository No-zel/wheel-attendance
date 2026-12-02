import type { Knex } from 'knex';

// Retain existing values and request payloads. The field now describes an award,
// so several winners can receive the same amount or prize in one round.
export async function up(db: Knex) {
  await db.schema.alterTable('bingo_winners', (table) => {
    table.dropUnique(['round_id', 'card_label']);
  });
}

export async function down(db: Knex) {
  await db.schema.alterTable('bingo_winners', (table) => {
    table.unique(['round_id', 'card_label']);
  });
}
