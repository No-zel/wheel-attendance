import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.createTable('name_picker_lists', (table) => {
    table.uuid('event_id').primary().references('id').inTable('events');
    table.uuid('list_id').notNullable();
    table.jsonb('names').notNullable();
    table.boolean('remove_picked').notNullable().defaultTo(true);
    table.integer('version').notNullable().defaultTo(1);
  });
  await db.schema.createTable('name_picker_draws', (table) => {
    table.uuid('id').primary();
    table.uuid('event_id').notNullable().references('id').inTable('events');
    table.uuid('list_id').notNullable();
    table.uuid('request_id').notNullable().unique();
    table.integer('list_version').notNullable();
    table.uuid('initiated_by').notNullable().references('id').inTable('users');
    table.jsonb('names').notNullable();
    table.integer('winner_ordinal').notNullable();
    table.integer('animation_target').notNullable();
    table.timestamp('starts_at', { useTz: true }).notNullable();
    table.timestamp('reveal_at', { useTz: true }).notNullable();
    table.index(['event_id', 'starts_at']);
  });
  await db.raw(`
    ALTER TABLE name_picker_lists ADD CONSTRAINT picker_names_valid
      CHECK (jsonb_typeof(names) = 'array' AND jsonb_array_length(names) BETWEEN 1 AND 500);
    ALTER TABLE name_picker_draws ADD CONSTRAINT picker_draw_valid CHECK (
      jsonb_typeof(names) = 'array' AND jsonb_array_length(names) BETWEEN 1 AND 500
      AND winner_ordinal >= 0 AND winner_ordinal < jsonb_array_length(names)
      AND animation_target >= 0 AND animation_target < jsonb_array_length(names)
      AND list_version > 0 AND reveal_at > starts_at);
    CREATE FUNCTION guard_name_picker_history() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'Name picker history is immutable' USING ERRCODE='23514'; END $$;
    CREATE TRIGGER immutable_name_picker_draw BEFORE UPDATE OR DELETE ON name_picker_draws
      FOR EACH ROW EXECUTE FUNCTION guard_name_picker_history();
  `);
}
export async function down(db: Knex) {
  await db.schema.dropTable('name_picker_draws');
  await db.raw('DROP FUNCTION guard_name_picker_history()');
  await db.schema.dropTable('name_picker_lists');
}
