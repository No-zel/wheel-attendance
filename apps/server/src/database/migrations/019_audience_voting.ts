import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.alterTable('judging_contests', (t) =>
    t.boolean('audience_display').notNullable().defaultTo(false),
  );
  await db.schema.createTable('judging_audience_polls', (t) => {
    t.uuid('event_id').primary().references('event_id').inTable('judging_contests');
    t.text('status').notNullable().defaultTo('draft');
    t.text('reveal_phase').notNullable().defaultTo('hidden');
    t.integer('version').notNullable().defaultTo(0);
    t.jsonb('results').notNullable().defaultTo('[]');
    t.timestamp('revealed_at', { useTz: true });
  });
  await db.raw(`ALTER TABLE judging_audience_polls ADD CHECK (status IN ('draft','open','closed')),
    ADD CHECK (reveal_phase IN ('hidden','teasing','revealed')), ADD CHECK (version >= 0),
    ADD CHECK (reveal_phase = 'hidden' OR status = 'closed'),
    ADD CHECK ((reveal_phase = 'revealed') = (revealed_at IS NOT NULL))`);
  await db.schema.createTable('judging_audience_passes', (t) => {
    t.uuid('event_id').notNullable();
    t.uuid('participant_id').notNullable();
    t.text('credential_hash').notNullable().unique();
    t.primary(['event_id', 'participant_id']);
    t.foreign(['event_id', 'participant_id'])
      .references(['event_id', 'participant_id'])
      .inTable('event_participants');
  });
  await db.schema.createTable('judging_audience_votes', (t) => {
    t.uuid('event_id').notNullable().references('event_id').inTable('judging_audience_polls');
    t.uuid('participant_id').notNullable();
    t.integer('contestant').notNullable();
    t.uuid('request_id').notNullable().unique();
    t.timestamp('submitted_at', { useTz: true }).notNullable().defaultTo(db.fn.now());
    t.primary(['event_id', 'participant_id']);
    t.foreign(['event_id', 'participant_id'])
      .references(['event_id', 'participant_id'])
      .inTable('judging_audience_passes');
  });
  await db.schema.createTable('judging_audience_actions', (t) => {
    t.uuid('request_id').primary();
    t.uuid('event_id').notNullable().references('event_id').inTable('judging_audience_polls');
    t.uuid('actor_id').notNullable().references('id').inTable('users');
    t.jsonb('input').notNullable();
    t.integer('version').notNullable();
    t.unique(['event_id', 'version']);
  });
  await db.raw(`ALTER TABLE judging_audience_passes ADD CHECK (credential_hash ~ '^[a-f0-9]{64}$');
    ALTER TABLE judging_audience_votes ADD CHECK (contestant BETWEEN 0 AND 49);
    CREATE FUNCTION protect_audience_history() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Audience voting history is immutable'; END $$;
    CREATE TRIGGER audience_votes_immutable BEFORE UPDATE OR DELETE ON judging_audience_votes FOR EACH ROW EXECUTE FUNCTION protect_audience_history();
    CREATE TRIGGER audience_actions_immutable BEFORE UPDATE OR DELETE ON judging_audience_actions FOR EACH ROW EXECUTE FUNCTION protect_audience_history();
    CREATE FUNCTION protect_audience_poll() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF OLD.status = 'closed' AND (NEW.status <> 'closed' OR NEW.results IS DISTINCT FROM OLD.results) THEN RAISE EXCEPTION 'Closed audience results are immutable'; END IF;
      RETURN NEW; END $$;
    CREATE TRIGGER audience_poll_closed BEFORE UPDATE ON judging_audience_polls FOR EACH ROW EXECUTE FUNCTION protect_audience_poll();
    CREATE FUNCTION validate_audience_vote() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      PERFORM 1 FROM events WHERE id = NEW.event_id AND status = 'active' FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Audience voting event is unavailable'; END IF;
      IF NOT EXISTS (SELECT 1 FROM judging_audience_polls WHERE event_id = NEW.event_id AND status = 'open') THEN RAISE EXCEPTION 'Audience voting is not open'; END IF;
      IF NOT EXISTS (SELECT 1 FROM attendance a JOIN participants p ON p.id = a.participant_id WHERE a.event_id = NEW.event_id AND a.participant_id = NEW.participant_id AND a.status = 'present' AND p.status = 'active') THEN RAISE EXCEPTION 'Registered attendance is required'; END IF;
      IF NEW.contestant >= (SELECT jsonb_array_length(setup->'contestants') FROM judging_contests WHERE event_id = NEW.event_id) THEN RAISE EXCEPTION 'Invalid audience contestant'; END IF;
      RETURN NEW; END $$;
    CREATE TRIGGER audience_vote_valid BEFORE INSERT ON judging_audience_votes FOR EACH ROW EXECUTE FUNCTION validate_audience_vote()`);
}
export async function down(db: Knex) {
  await db.schema.dropTable('judging_audience_actions');
  await db.schema.dropTable('judging_audience_votes');
  await db.schema.dropTable('judging_audience_passes');
  await db.schema.dropTable('judging_audience_polls');
  await db.raw(
    'DROP FUNCTION validate_audience_vote(); DROP FUNCTION protect_audience_poll(); DROP FUNCTION protect_audience_history()',
  );
  await db.schema.alterTable('judging_contests', (t) => t.dropColumn('audience_display'));
}
