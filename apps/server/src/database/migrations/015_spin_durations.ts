import type { Knex } from 'knex';

export async function up(db: Knex) {
  for (const table of ['prizes', 'name_picker_lists']) {
    await db.schema.alterTable(table, (t) => {
      t.integer('spin_duration_ms').notNullable().defaultTo(5000);
    });
    await db.raw(
      `ALTER TABLE ?? ADD CHECK (spin_duration_ms BETWEEN 5000 AND 30000 AND spin_duration_ms % 1000 = 0)`,
      [table],
    );
  }
}

export async function down(db: Knex) {
  for (const table of ['name_picker_lists', 'prizes']) {
    await db.schema.alterTable(table, (t) => t.dropColumn('spin_duration_ms'));
  }
}
