import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.createTable('bingo_rounds', (t) => {
    t.uuid('id').primary();
    t.uuid('event_id').notNullable().references('id').inTable('events');
    t.integer('number').notNullable();
    t.jsonb('pattern').notNullable();
    t.unique(['event_id', 'number']);
    t.unique(['event_id', 'id']);
  });
  await db.schema.createTable('bingo_actions', (t) => {
    t.uuid('request_id').primary();
    t.uuid('event_id').notNullable().references('id').inTable('events');
    t.uuid('actor_id').notNullable().references('id').inTable('users');
    t.jsonb('input').notNullable();
    t.integer('version').notNullable();
    t.unique(['event_id', 'version']);
  });
  await db.schema.createTable('bingo_calls', (t) => {
    t.uuid('id').primary();
    t.uuid('round_id').notNullable().references('id').inTable('bingo_rounds');
    t.integer('number').notNullable();
    t.integer('ordinal').notNullable();
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(db.fn.now());
    t.unique(['round_id', 'number']);
    t.unique(['round_id', 'ordinal']);
  });
  await db.schema.createTable('bingo_winners', (t) => {
    t.uuid('id').primary();
    t.uuid('round_id').notNullable().references('id').inTable('bingo_rounds');
    t.string('name', 120).notNullable();
    t.string('card_label', 80).notNullable();
    t.integer('last_ball').notNullable();
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(db.fn.now());
    t.unique(['round_id', 'card_label']);
  });
  await db.raw(`
    ALTER TABLE bingo_calls ADD CHECK (number BETWEEN 1 AND 75 AND ordinal BETWEEN 1 AND 75);
    ALTER TABLE bingo_rounds ADD CHECK (number > 0);
    ALTER TABLE bingo_actions ADD CHECK (version > 0);
    ALTER TABLE bingo_winners ADD CHECK (last_ball BETWEEN 1 AND 75);
    CREATE FUNCTION guard_bingo_history() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'Bingo history is immutable' USING ERRCODE='23514'; END $$;
  `);
  for (const table of ['bingo_rounds', 'bingo_actions', 'bingo_calls', 'bingo_winners']) {
    await db.raw(`CREATE TRIGGER immutable_bingo BEFORE UPDATE OR DELETE ON ${table}
      FOR EACH ROW EXECUTE FUNCTION guard_bingo_history()`);
  }
}
export async function down(db: Knex) {
  for (const table of ['bingo_winners', 'bingo_calls', 'bingo_actions', 'bingo_rounds'])
    await db.schema.dropTable(table);
  await db.raw('DROP FUNCTION guard_bingo_history()');
}
