import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.alterTable('question_game_states', (t) => {
    t.integer('visible_choices').notNullable().defaultTo(0);
  });
  await db('question_game_states')
    .whereIn('phase', ['choices', 'countdown', 'revealed'])
    .update({ visible_choices: 4 });
  await db.raw(`ALTER TABLE question_game_states
    ADD CHECK (visible_choices BETWEEN 0 AND 4),
    ADD CHECK (
      (phase = 'idle' AND visible_choices = 0) OR
      (phase = 'question' AND visible_choices < 4) OR
      (phase IN ('choices', 'countdown', 'revealed') AND visible_choices = 4)
    )`);
}

export async function down(db: Knex) {
  await db.schema.alterTable('question_game_states', (t) => t.dropColumn('visible_choices'));
}
