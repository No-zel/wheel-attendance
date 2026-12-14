import type { Knex } from 'knex';

export async function validateVote(
  db: Knex,
  choices: 'contestants' | 'nominations',
  eligibility: 'present' | 'assigned' = 'present',
) {
  const ballot =
    choices === 'nominations'
      ? 'SELECT nominations FROM judging_audience_polls WHERE event_id = NEW.event_id'
      : "SELECT setup->'contestants' FROM judging_contests WHERE event_id = NEW.event_id";
  const voters =
    eligibility === 'present'
      ? "attendance a JOIN participants p ON p.id = a.participant_id WHERE a.event_id = NEW.event_id AND a.participant_id = NEW.participant_id AND a.status = 'present' AND p.status = 'active'"
      : "event_participants ep JOIN participants p ON p.id = ep.participant_id WHERE ep.event_id = NEW.event_id AND ep.participant_id = NEW.participant_id AND p.status = 'active'";
  await db.raw(`CREATE OR REPLACE FUNCTION validate_audience_vote() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    PERFORM 1 FROM events WHERE id = NEW.event_id AND status = 'active' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Audience voting event is unavailable'; END IF;
    IF NOT EXISTS (SELECT 1 FROM judging_audience_polls WHERE event_id = NEW.event_id AND status = 'open') THEN RAISE EXCEPTION 'Audience voting is not open'; END IF;
    IF NOT EXISTS (SELECT 1 FROM ${voters}) THEN RAISE EXCEPTION 'An eligible event participant is required'; END IF;
    IF NEW.contestant >= jsonb_array_length((${ballot})) THEN RAISE EXCEPTION 'Invalid audience choice'; END IF;
    RETURN NEW; END $$`);
}

async function referenceVoters(db: Knex, table: 'event_participants' | 'judging_audience_passes') {
  await db.schema.alterTable('judging_audience_votes', (t) => {
    t.dropForeign(['event_id', 'participant_id']);
    t.foreign(['event_id', 'participant_id'])
      .references(['event_id', 'participant_id'])
      .inTable(table);
  });
}

export async function up(db: Knex) {
  await db.schema.alterTable('judging_audience_polls', (t) =>
    t.jsonb('nominations').notNullable().defaultTo('[]'),
  );
  // Preserve ordinal choices on legacy ballots that have already opened.
  await db.raw(`UPDATE judging_audience_polls AS poll
    SET nominations = contest.setup->'contestants'
    FROM judging_contests AS contest
    WHERE poll.event_id = contest.event_id AND poll.status <> 'draft'`);
  await db.raw(`ALTER TABLE judging_audience_polls
    ADD CONSTRAINT audience_nominations_valid CHECK (
      jsonb_typeof(nominations) = 'array' AND jsonb_array_length(nominations) <= 50
      AND (status = 'draft' OR jsonb_array_length(nominations) > 0)
    );
    CREATE FUNCTION protect_audience_nominations() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF OLD.status <> 'draft' AND (NEW.status = 'draft' OR NEW.nominations IS DISTINCT FROM OLD.nominations) THEN
        RAISE EXCEPTION 'Opened audience nominations are immutable';
      END IF;
      RETURN NEW; END $$;
    CREATE TRIGGER audience_nominations_immutable BEFORE UPDATE ON judging_audience_polls
      FOR EACH ROW EXECUTE FUNCTION protect_audience_nominations()`);
  await referenceVoters(db, 'event_participants');
  await validateVote(db, 'nominations');
}

export async function down(db: Knex) {
  // A legacy app cannot interpret new nominations or accept votes without passes.
  const incompatible = await db.raw(`SELECT 1 FROM judging_audience_polls AS poll
    JOIN judging_contests AS contest ON contest.event_id = poll.event_id
    WHERE (poll.status <> 'draft' AND poll.nominations IS DISTINCT FROM contest.setup->'contestants')
      OR EXISTS (SELECT 1 FROM judging_audience_votes AS vote
        WHERE vote.event_id = poll.event_id AND NOT EXISTS (SELECT 1 FROM judging_audience_passes AS pass
          WHERE pass.event_id = vote.event_id AND pass.participant_id = vote.participant_id))
    LIMIT 1`);
  if (incompatible.rows.length) throw new Error('Cannot roll back name-based audience ballots.');
  await validateVote(db, 'contestants');
  await referenceVoters(db, 'judging_audience_passes');
  await db.raw(`DROP TRIGGER audience_nominations_immutable ON judging_audience_polls;
    DROP FUNCTION protect_audience_nominations()`);
  await db.schema.alterTable('judging_audience_polls', (t) => t.dropColumn('nominations'));
}
