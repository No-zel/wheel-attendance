import type { Knex } from 'knex';
export async function up(db: Knex) {
  await db.schema.createTable('question_game_rounds', (t) => {
    t.uuid('id').primary();
    t.uuid('event_id').notNullable().references('id').inTable('events');
    t.jsonb('content').notNullable();
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(db.fn.now());
    t.unique(['event_id', 'id']);
  });
  await db.schema.createTable('question_game_states', (t) => {
    t.uuid('event_id').primary().references('id').inTable('events');
    t.uuid('round_id').notNullable();
    t.foreign(['event_id', 'round_id'])
      .references(['event_id', 'id'])
      .inTable('question_game_rounds');
    t.text('phase').notNullable();
    t.timestamp('reveal_at', { useTz: true });
    t.integer('version').notNullable();
  });
  await db.raw(
    "ALTER TABLE question_game_states ADD CHECK (phase IN ('idle', 'question', 'choices', 'countdown', 'revealed')), ADD CHECK (phase <> 'countdown' OR reveal_at IS NOT NULL)",
  );
  await db.schema.createTable('question_game_actions', (t) => {
    t.uuid('request_id').primary();
    t.uuid('event_id').notNullable().references('id').inTable('events');
    t.uuid('actor_id').notNullable().references('id').inTable('users');
    t.jsonb('input').notNullable();
    t.integer('version').notNullable();
    t.unique(['event_id', 'version']);
  });
}
export async function down(db: Knex) {
  await db.schema.dropTable('question_game_actions');
  await db.schema.dropTable('question_game_states');
  await db.schema.dropTable('question_game_rounds');
}
