import type { Knex } from 'knex';

export async function up(db: Knex) {
  // Calls remain immutable; reversals preserve the original number and ordering.
  await db.schema.createTable('bingo_call_reversals', (t) => {
    t.uuid('call_id').primary().references('id').inTable('bingo_calls');
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(db.fn.now());
  });
  await db.raw(`
    CREATE TRIGGER immutable_bingo BEFORE UPDATE OR DELETE ON bingo_call_reversals
      FOR EACH ROW EXECUTE FUNCTION guard_bingo_history();
    ALTER TABLE bingo_calls DROP CONSTRAINT bingo_calls_round_id_number_unique;
    ALTER TABLE bingo_calls DROP CONSTRAINT bingo_calls_check;
    ALTER TABLE bingo_calls ADD CONSTRAINT bingo_calls_check
      CHECK (number BETWEEN 1 AND 75 AND ordinal > 0);
  `);
}

export async function down(db: Knex) {
  // Refuse to discard correction history, including rounds without repeated numbers.
  if (await db('bingo_call_reversals').first())
    throw new Error('Cannot roll back Bingo undo after calls have been reversed.');
  await db.schema.dropTable('bingo_call_reversals');
  await db.raw(`
    ALTER TABLE bingo_calls ADD CONSTRAINT bingo_calls_round_id_number_unique UNIQUE (round_id, number);
    ALTER TABLE bingo_calls DROP CONSTRAINT bingo_calls_check;
    ALTER TABLE bingo_calls ADD CONSTRAINT bingo_calls_check
      CHECK (number BETWEEN 1 AND 75 AND ordinal BETWEEN 1 AND 75);
  `);
}
