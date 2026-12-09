import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.createTable('raffle_redraw_requests', (t) => {
    t.uuid('request_id').primary();
    t.uuid('event_id').notNullable().references('id').inTable('events');
    t.uuid('prize_id').notNullable().references('id').inTable('prizes');
    t.uuid('previous_draw_id').notNullable().unique().references('id').inTable('raffle_draws');
    t.uuid('actor_id').notNullable().references('id').inTable('users');
    t.text('reason').notNullable();
    t.uuid('completed_draw_id').nullable().unique().references('id').inTable('raffle_draws');
  });
  await db.raw(
    'CREATE UNIQUE INDEX one_pending_redraw ON raffle_redraw_requests(event_id) WHERE completed_draw_id IS NULL',
  );
  await db.schema.alterTable('name_picker_draws', (t) => {
    t.jsonb('pick_decision').nullable();
  });
  await db.schema.createTable('name_picker_removals', (t) => {
    t.uuid('draw_id').primary().references('id').inTable('name_picker_draws');
  });
  // Preserve exclusions already applied before this change.
  await db.raw(`INSERT INTO name_picker_removals(draw_id)
    SELECT d.id FROM name_picker_draws d JOIN name_picker_lists l
      ON l.event_id=d.event_id AND l.list_id=d.list_id
    WHERE l.remove_picked AND d.reveal_at <= clock_timestamp()`);
  await db.raw(`
    CREATE TRIGGER immutable_name_picker_removal BEFORE UPDATE OR DELETE ON name_picker_removals
      FOR EACH ROW EXECUTE FUNCTION guard_name_picker_history();
    ALTER TABLE raffle_redraw_requests
      ADD FOREIGN KEY(event_id,previous_draw_id) REFERENCES raffle_draws(event_id,id),
      ADD FOREIGN KEY(event_id,completed_draw_id) REFERENCES raffle_draws(event_id,id),
      ADD FOREIGN KEY(event_id,prize_id) REFERENCES prizes(event_id,id);
  `);
}

export async function down(db: Knex) {
  await db.schema.dropTable('name_picker_removals');
  await db.schema.alterTable('name_picker_draws', (t) => t.dropColumn('pick_decision'));
  await db.schema.dropTable('raffle_redraw_requests');
}
