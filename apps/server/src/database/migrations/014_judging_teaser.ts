import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.alterTable('judging_contests', (t) => {
    t.text('reveal_phase').notNullable().defaultTo('revealed');
  });
  await db.raw(`ALTER TABLE judging_contests ADD CONSTRAINT judging_reveal_phase_check
    CHECK (reveal_phase IN ('teasing','revealed') AND
      (reveal_phase <> 'teasing' OR (reveal_mode IN ('third','second','first') AND revealed_at IS NULL)))`);
}

export async function down(db: Knex) {
  await db.schema.alterTable('judging_contests', (t) => t.dropColumn('reveal_phase'));
}
