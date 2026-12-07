import type { Knex } from 'knex';
export async function up(db: Knex) {
  await db.schema.createTable('judging_contests', (t) => {
    t.uuid('event_id').primary().references('id').inTable('events');
    t.jsonb('setup').notNullable();
    t.string('status').notNullable().defaultTo('draft');
  });
  await db.raw(
    "ALTER TABLE judging_contests ADD CHECK (status IN ('draft','open','closed','published'))",
  );
  await db.schema.createTable('judging_judges', (t) => {
    t.uuid('id').primary();
    t.uuid('event_id').notNullable().references('event_id').inTable('judging_contests');
    t.string('name', 100).notNullable();
    t.string('credential_hash', 64).notNullable().unique();
    t.unique(['event_id', 'id']);
  });
  await db.schema.createTable('judging_ballots', (t) => {
    t.uuid('event_id').notNullable();
    t.uuid('judge_id').notNullable();
    t.integer('contestant').notNullable();
    t.jsonb('scores').notNullable();
    t.timestamp('submitted_at', { useTz: true }).notNullable().defaultTo(db.fn.now());
    t.primary(['event_id', 'judge_id', 'contestant']);
    t.foreign(['event_id', 'judge_id']).references(['event_id', 'id']).inTable('judging_judges');
  });
  await db.raw(`CREATE FUNCTION protect_judging_ballot() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Submitted scorecards are immutable'; END $$;
    CREATE TRIGGER judging_ballots_immutable BEFORE UPDATE OR DELETE ON judging_ballots FOR EACH ROW EXECUTE FUNCTION protect_judging_ballot()`);
}
export async function down(db: Knex) {
  await db.schema.dropTable('judging_ballots');
  await db.raw('DROP FUNCTION protect_judging_ballot()');
  await db.schema.dropTable('judging_judges');
  await db.schema.dropTable('judging_contests');
}
