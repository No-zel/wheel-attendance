import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.alterTable('judging_contests', (t) => {
    t.text('reveal_mode').notNullable().defaultTo('hidden');
    t.integer('reveal_version').notNullable().defaultTo(0);
    t.timestamp('revealed_at', { useTz: true }).nullable();
  });
  // Preserve contests whose full results were already explicitly published.
  await db('judging_contests').where('status', 'published').update({ reveal_mode: 'all' });
  await db.raw(`ALTER TABLE judging_contests ADD CHECK (reveal_mode IN ('hidden','third','second','first','all')),
    ADD CHECK (reveal_version >= 0),
    ADD CHECK (status = 'published' OR reveal_mode = 'hidden')`);
}

export async function down(db: Knex) {
  await db.schema.alterTable('judging_contests', (t) => {
    t.dropColumn('reveal_mode');
    t.dropColumn('reveal_version');
    t.dropColumn('revealed_at');
  });
}
