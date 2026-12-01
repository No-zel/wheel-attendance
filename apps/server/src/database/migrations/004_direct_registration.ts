import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.alterTable('attendance', (table) => {
    table.binary('photo_data');
    table.uuid('registration_request_id');
    table.text('registration_key');
    table.text('registration_fingerprint');
    table.unique(['event_id', 'registration_request_id']);
    table.unique(['event_id', 'registration_key']);
  });
}

export async function down(db: Knex) {
  await db.schema.alterTable('attendance', (table) => {
    table.dropUnique(['event_id', 'registration_request_id']);
    table.dropUnique(['event_id', 'registration_key']);
    table.dropColumns(
      'photo_data',
      'registration_request_id',
      'registration_key',
      'registration_fingerprint',
    );
  });
}
