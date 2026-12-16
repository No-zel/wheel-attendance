import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw(`
    CREATE SEQUENCE attendance_welcome_sequence;
    ALTER TABLE attendance ADD COLUMN welcome_sequence bigint;
    CREATE INDEX attendance_welcome_feed ON attendance(event_id, welcome_sequence)
      WHERE welcome_sequence IS NOT NULL;
  `);
}

export async function down(db: Knex) {
  await db.raw(`
    ALTER TABLE attendance DROP COLUMN welcome_sequence;
    DROP SEQUENCE attendance_welcome_sequence;
  `);
}
