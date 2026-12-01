import type { Knex } from 'knex';
export async function up(db: Knex) {
  await db.schema.alterTable('events', (t) => {
    t.binary('logo_data');
    t.integer('version').notNullable().defaultTo(1);
  });
  await db.schema.alterTable('participants', (t) => {
    t.integer('version').notNullable().defaultTo(1);
  });
  await db.raw(
    'CREATE UNIQUE INDEX participants_employee_normalized ON participants (upper(employee_id)) WHERE employee_id IS NOT NULL',
  );
  await db.raw('CREATE UNIQUE INDEX departments_name_normalized ON departments (lower(name))');
  await db.schema.alterTable('event_participants', (t) => {
    t.timestamp('credential_issued_at', { useTz: true });
  });
  await db.schema.alterTable('attendance', (t) => {
    t.integer('version').notNullable().defaultTo(1);
  });
}
export async function down(db: Knex) {
  await db.schema.alterTable('attendance', (t) => t.dropColumn('version'));
  await db.schema.alterTable('event_participants', (t) => t.dropColumn('credential_issued_at'));
  await db.raw('DROP INDEX departments_name_normalized');
  await db.raw('DROP INDEX participants_employee_normalized');
  await db.schema.alterTable('participants', (t) => t.dropColumn('version'));
  await db.schema.alterTable('events', (t) => t.dropColumns('version', 'logo_data'));
}
