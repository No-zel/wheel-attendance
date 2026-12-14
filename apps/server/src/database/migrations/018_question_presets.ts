import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.createTable('question_game_presets', (t) => {
    t.uuid('id').primary();
    t.uuid('event_id').notNullable().references('id').inTable('events');
    t.jsonb('content').notNullable();
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(db.fn.now());
    t.index(['event_id', 'created_at']);
  });
  await db.schema.createTable('question_game_preset_actions', (t) => {
    t.uuid('request_id').primary();
    t.uuid('event_id').notNullable().references('id').inTable('events');
    t.uuid('actor_id').notNullable().references('id').inTable('users');
    t.jsonb('input').notNullable();
    t.integer('version').notNullable();
    t.unique(['event_id', 'version']);
  });
}

export async function down(db: Knex) {
  await db.schema.dropTable('question_game_preset_actions');
  await db.schema.dropTable('question_game_presets');
}
