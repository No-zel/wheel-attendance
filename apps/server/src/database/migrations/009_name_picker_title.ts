import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.alterTable('name_picker_lists', (table) => {
    table.string('title', 150).notNullable().defaultTo('Name Picker');
  });
  await db.raw(
    'ALTER TABLE name_picker_lists ADD CONSTRAINT picker_title_valid CHECK (length(trim(title)) BETWEEN 1 AND 150)',
  );
}
export async function down(db: Knex) {
  await db.schema.alterTable('name_picker_lists', (table) => {
    table.dropColumn('title');
  });
}
