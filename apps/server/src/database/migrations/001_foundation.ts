import type { Knex } from 'knex';

export async function up(db: Knex): Promise<void> {
  await db.raw(`
    CREATE TABLE users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      email text NOT NULL UNIQUE CHECK (email = lower(email)),
      name text NOT NULL, password_hash text NOT NULL,
      role text NOT NULL CHECK (role IN ('admin','registration_staff','raffle_operator')),
      active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE,
      name text NOT NULL, starts_at timestamptz NOT NULL, venue text NOT NULL DEFAULT '',
      description text NOT NULL DEFAULT '', logo_path text, theme text NOT NULL DEFAULT 'christmas',
      status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
      registration_open boolean NOT NULL DEFAULT false, self_service_enabled boolean NOT NULL DEFAULT false,
      present_only boolean NOT NULL DEFAULT true, exclude_previous_winners boolean NOT NULL DEFAULT true,
      eligible_department_id uuid, require_confirmation boolean NOT NULL DEFAULT true,
      spin_duration_ms integer NOT NULL DEFAULT 8000 CHECK (spin_duration_ms BETWEEN 3000 AND 30000),
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX one_active_event ON events ((true)) WHERE status = 'active';
    CREATE TABLE departments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL UNIQUE
    );
    ALTER TABLE events ADD FOREIGN KEY (eligible_department_id) REFERENCES departments(id);
    CREATE TABLE participants (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), employee_id text UNIQUE,
      first_name text NOT NULL, middle_name text NOT NULL DEFAULT '', last_name text NOT NULL,
      department_id uuid REFERENCES departments(id), position text,
      status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
      CHECK (employee_id IS NULL OR length(trim(employee_id)) > 0)
    );
    CREATE INDEX participants_department ON participants(department_id);
    CREATE INDEX participants_name ON participants(last_name, first_name);
    CREATE TABLE event_participants (
      event_id uuid NOT NULL REFERENCES events(id), participant_id uuid NOT NULL REFERENCES participants(id),
      credential_hash text, qr_token_hash text UNIQUE,
      created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (event_id, participant_id)
    );
    CREATE TABLE stations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid NOT NULL REFERENCES events(id),
      name text NOT NULL, active boolean NOT NULL DEFAULT true,
      UNIQUE (event_id, name), UNIQUE (event_id, id)
    );
    CREATE TABLE attendance (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid NOT NULL, participant_id uuid NOT NULL,
      checked_in_at timestamptz NOT NULL DEFAULT now(),
      method text NOT NULL CHECK (method IN ('self_service','staff_assisted')),
      station_id uuid, recorded_by uuid REFERENCES users(id),
      status text NOT NULL DEFAULT 'present' CHECK (status IN ('present','voided')),
      updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(event_id, participant_id),
      FOREIGN KEY (event_id, participant_id) REFERENCES event_participants(event_id, participant_id),
      FOREIGN KEY (event_id, station_id) REFERENCES stations(event_id, id),
      CHECK (method <> 'staff_assisted' OR recorded_by IS NOT NULL)
    );
    CREATE INDEX attendance_event_status ON attendance(event_id, status, checked_in_at DESC);
    CREATE TABLE prizes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid NOT NULL REFERENCES events(id),
      name text NOT NULL, description text NOT NULL DEFAULT '', category text NOT NULL DEFAULT 'Minor Prize',
      quantity integer NOT NULL CHECK(quantity > 0), image_path text, draw_order integer NOT NULL DEFAULT 0,
      allow_previous_winners boolean NOT NULL DEFAULT false,
      status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
      created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (event_id, id)
    );
    CREATE INDEX prizes_event_order ON prizes(event_id, draw_order);
    CREATE TABLE raffle_draws (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid NOT NULL REFERENCES events(id),
      prize_id uuid NOT NULL, initiated_by uuid NOT NULL REFERENCES users(id),
      status text NOT NULL CHECK (status IN ('spinning','revealed','confirmed','redrawn')),
      starts_at timestamptz NOT NULL DEFAULT now(), reveal_at timestamptz NOT NULL,
      completed_at timestamptz, redraw_reason text, previous_draw_id uuid,
      UNIQUE(event_id,id), FOREIGN KEY(event_id,prize_id) REFERENCES prizes(event_id,id),
      FOREIGN KEY(event_id,previous_draw_id) REFERENCES raffle_draws(event_id,id),
      CHECK (reveal_at >= starts_at),
      CHECK (status <> 'redrawn' OR length(trim(redraw_reason)) > 0 AND redraw_reason IS NOT NULL)
    );
    CREATE UNIQUE INDEX one_live_draw_per_event ON raffle_draws(event_id) WHERE status IN ('spinning','revealed');
    CREATE TABLE raffle_draw_entries (
      draw_id uuid NOT NULL, event_id uuid NOT NULL, participant_id uuid NOT NULL,
      ordinal integer NOT NULL CHECK(ordinal >= 0), display_name text NOT NULL,
      department_name text, employee_id text,
      PRIMARY KEY(draw_id, participant_id), UNIQUE(draw_id, ordinal),
      FOREIGN KEY(event_id,draw_id) REFERENCES raffle_draws(event_id,id),
      FOREIGN KEY(event_id,participant_id) REFERENCES event_participants(event_id,participant_id)
    );
    CREATE TABLE raffle_winners (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid NOT NULL,
      draw_id uuid NOT NULL UNIQUE, participant_id uuid NOT NULL,
      status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','claimed','redrawn')),
      confirmed_by uuid REFERENCES users(id), confirmed_at timestamptz,
      claimed_by uuid REFERENCES users(id), claimed_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      FOREIGN KEY(event_id,draw_id) REFERENCES raffle_draws(event_id,id),
      FOREIGN KEY(draw_id,participant_id) REFERENCES raffle_draw_entries(draw_id,participant_id)
    );
    CREATE INDEX winners_event_status ON raffle_winners(event_id,status);
    CREATE TABLE audit_logs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid REFERENCES events(id),
      actor_id uuid REFERENCES users(id), action text NOT NULL, entity_type text NOT NULL,
      entity_id text, reason text, details jsonb NOT NULL DEFAULT '{}',
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX audit_event_time ON audit_logs(event_id,created_at DESC);
    CREATE TABLE sessions (sid varchar PRIMARY KEY, sess json NOT NULL, expire timestamptz NOT NULL);
    CREATE INDEX sessions_expiry ON sessions(expire);
  `);
}

export async function down(db: Knex): Promise<void> {
  // Explicit reverse dependency order; rollback is an operator-only destructive action.
  for (const table of [
    'sessions',
    'audit_logs',
    'raffle_winners',
    'raffle_draw_entries',
    'raffle_draws',
    'prizes',
    'attendance',
    'stations',
    'event_participants',
    'participants',
  ]) {
    await db.schema.dropTable(table);
  }
  await db.raw('ALTER TABLE events DROP CONSTRAINT events_eligible_department_id_fkey');
  await db.schema.dropTable('departments');
  await db.schema.dropTable('events');
  await db.schema.dropTable('users');
}
