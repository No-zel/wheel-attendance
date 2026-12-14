import type { Knex } from 'knex';
import { validateVote } from './020_audience_nominations.js';

export async function up(db: Knex) {
  await db.schema.createTable('judging_audience_nominee_photos', (t) => {
    t.uuid('event_id').notNullable().references('event_id').inTable('judging_audience_polls');
    t.uuid('participant_id').notNullable();
    t.binary('photo_data').notNullable();
    t.primary(['event_id', 'participant_id']);
    t.foreign(['event_id', 'participant_id'])
      .references(['event_id', 'participant_id'])
      .inTable('event_participants');
  });
  await validateVote(db, 'nominations', 'assigned');
}

export async function down(db: Knex) {
  const current = await db('judging_audience_polls')
    .whereRaw(
      "EXISTS (SELECT 1 FROM jsonb_array_elements(nominations) AS entry WHERE jsonb_typeof(entry) = 'object')",
    )
    .first('event_id');
  if (current) throw new Error('Cannot roll back participant-based audience nominations.');
  await validateVote(db, 'nominations');
  await db.schema.dropTable('judging_audience_nominee_photos');
}
