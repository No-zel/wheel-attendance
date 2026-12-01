import type { Knex } from 'knex';
export async function up(db: Knex) {
  await db.raw(`
 ALTER TABLE prizes ADD COLUMN image_data bytea, ADD COLUMN version integer NOT NULL DEFAULT 1,
   ADD COLUMN awarded_quantity integer NOT NULL DEFAULT 0;
 UPDATE prizes p SET awarded_quantity=(SELECT count(*) FROM raffle_winners w JOIN raffle_draws d ON d.id=w.draw_id WHERE d.prize_id=p.id AND w.status <> 'redrawn');
 ALTER TABLE prizes ADD CONSTRAINT prizes_stock CHECK (awarded_quantity BETWEEN 0 AND quantity);
 ALTER TABLE raffle_draws ADD COLUMN request_id uuid UNIQUE,
   ADD COLUMN prize_snapshot jsonb NOT NULL DEFAULT '{}',
   ADD COLUMN rules_snapshot jsonb NOT NULL DEFAULT '{}',
   ADD COLUMN prize_image_data bytea,
   ADD COLUMN pool_size integer NOT NULL DEFAULT 0 CHECK(pool_size >= 0),
   ADD COLUMN animation_segments integer NOT NULL DEFAULT 1 CHECK(animation_segments BETWEEN 1 AND 60),
   ADD COLUMN animation_target integer NOT NULL DEFAULT 0,
   ADD COLUMN snapshot_sealed boolean NOT NULL DEFAULT false,
   ADD CONSTRAINT animation_target_valid CHECK(animation_target >= 0 AND animation_target < animation_segments);
 UPDATE raffle_draws d SET snapshot_sealed=true WHERE EXISTS(SELECT 1 FROM raffle_winners w WHERE w.draw_id=d.id);
 CREATE INDEX raffle_due ON raffle_draws(reveal_at) WHERE status='spinning';
 CREATE INDEX raffle_event_history ON raffle_draws(event_id,starts_at DESC,id);
 CREATE FUNCTION wheel_guard_entries() RETURNS trigger LANGUAGE plpgsql AS $$
 DECLARE sealed boolean;
 BEGIN
   IF TG_OP='UPDATE' THEN
     SELECT snapshot_sealed INTO sealed FROM raffle_draws WHERE id=OLD.draw_id FOR UPDATE;
     IF sealed THEN RAISE EXCEPTION 'Draw snapshot is immutable' USING ERRCODE='23514'; END IF;
   END IF;
   SELECT snapshot_sealed INTO sealed FROM raffle_draws WHERE id=CASE WHEN TG_OP='DELETE' THEN OLD.draw_id ELSE NEW.draw_id END FOR UPDATE;
   IF sealed THEN RAISE EXCEPTION 'Draw snapshot is immutable' USING ERRCODE='23514'; END IF;
   IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
 END $$;
 CREATE TRIGGER immutable_draw_entries BEFORE INSERT OR UPDATE OR DELETE ON raffle_draw_entries FOR EACH ROW EXECUTE FUNCTION wheel_guard_entries();
 CREATE FUNCTION wheel_guard_draw() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
   IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Draw history cannot be deleted' USING ERRCODE='23514'; END IF;
   IF OLD.status='spinning' AND NEW.status='revealed' AND clock_timestamp()<OLD.reveal_at THEN RAISE EXCEPTION 'Winner reveal is not due' USING ERRCODE='23514'; END IF;
   IF OLD.snapshot_sealed AND ROW(NEW.id,NEW.event_id,NEW.prize_id,NEW.initiated_by,NEW.starts_at,NEW.reveal_at,NEW.previous_draw_id,NEW.request_id,NEW.prize_snapshot,NEW.rules_snapshot,NEW.prize_image_data,NEW.pool_size,NEW.animation_segments,NEW.animation_target,NEW.snapshot_sealed)
      IS DISTINCT FROM ROW(OLD.id,OLD.event_id,OLD.prize_id,OLD.initiated_by,OLD.starts_at,OLD.reveal_at,OLD.previous_draw_id,OLD.request_id,OLD.prize_snapshot,OLD.rules_snapshot,OLD.prize_image_data,OLD.pool_size,OLD.animation_segments,OLD.animation_target,OLD.snapshot_sealed)
     THEN RAISE EXCEPTION 'Draw selection and snapshot are immutable' USING ERRCODE='23514'; END IF;
   IF NEW.status <> OLD.status AND NOT ((OLD.status='spinning' AND NEW.status='revealed') OR (OLD.status='revealed' AND NEW.status IN ('confirmed','redrawn')) OR (OLD.status='confirmed' AND NEW.status='redrawn'))
     THEN RAISE EXCEPTION 'Invalid draw transition' USING ERRCODE='23514'; END IF;
   IF OLD.status='redrawn' AND ROW(NEW.redraw_reason,NEW.completed_at) IS DISTINCT FROM ROW(OLD.redraw_reason,OLD.completed_at)
     THEN RAISE EXCEPTION 'Redraw history is immutable' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END $$;
 CREATE TRIGGER immutable_draw BEFORE UPDATE OR DELETE ON raffle_draws FOR EACH ROW EXECUTE FUNCTION wheel_guard_draw();
 CREATE FUNCTION wheel_guard_winner() RETURNS trigger LANGUAGE plpgsql AS $$
 DECLARE draw_status text;
 BEGIN
   IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Winner history cannot be deleted' USING ERRCODE='23514'; END IF;
   IF TG_OP='UPDATE' THEN
     IF ROW(NEW.id,NEW.event_id,NEW.draw_id,NEW.participant_id,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.event_id,OLD.draw_id,OLD.participant_id,OLD.created_at)
       THEN RAISE EXCEPTION 'Winner selection is immutable' USING ERRCODE='23514'; END IF;
     IF NEW.status <> OLD.status AND NOT ((OLD.status='pending' AND NEW.status IN ('confirmed','redrawn')) OR (OLD.status='confirmed' AND NEW.status IN ('claimed','redrawn')))
       THEN RAISE EXCEPTION 'Invalid winner transition' USING ERRCODE='23514'; END IF;
   END IF;
   SELECT status INTO draw_status FROM raffle_draws WHERE id=NEW.draw_id;
   IF NEW.status='confirmed' AND draw_status NOT IN ('revealed','confirmed') OR NEW.status='claimed' AND draw_status<>'confirmed' OR NEW.status='redrawn' AND draw_status<>'redrawn'
     THEN RAISE EXCEPTION 'Winner and draw status do not agree' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END $$;
 CREATE TRIGGER immutable_winner BEFORE INSERT OR UPDATE OR DELETE ON raffle_winners FOR EACH ROW EXECUTE FUNCTION wheel_guard_winner();
 CREATE FUNCTION wheel_reserve_stock() RETURNS trigger LANGUAGE plpgsql AS $$
 DECLARE prize uuid;
 BEGIN
   SELECT prize_id INTO prize FROM raffle_draws WHERE id=NEW.draw_id;
   IF TG_OP='INSERT' AND NEW.status<>'redrawn' THEN
     UPDATE prizes SET awarded_quantity=awarded_quantity+1 WHERE id=prize;
     UPDATE raffle_draws SET snapshot_sealed=true WHERE id=NEW.draw_id;
   ELSIF TG_OP='UPDATE' AND OLD.status<>'redrawn' AND NEW.status='redrawn' THEN
     UPDATE prizes SET awarded_quantity=awarded_quantity-1 WHERE id=prize;
   END IF;
   RETURN NEW;
 END $$;
 CREATE TRIGGER reserve_prize_stock AFTER INSERT OR UPDATE ON raffle_winners FOR EACH ROW EXECUTE FUNCTION wheel_reserve_stock();
 `);
}
export async function down(db: Knex) {
  await db.raw(`
 DROP TRIGGER reserve_prize_stock ON raffle_winners; DROP FUNCTION wheel_reserve_stock();
 DROP TRIGGER immutable_winner ON raffle_winners; DROP FUNCTION wheel_guard_winner();
 DROP TRIGGER immutable_draw ON raffle_draws; DROP FUNCTION wheel_guard_draw();
 DROP TRIGGER immutable_draw_entries ON raffle_draw_entries; DROP FUNCTION wheel_guard_entries();
 DROP INDEX raffle_due; DROP INDEX raffle_event_history;
 ALTER TABLE raffle_draws DROP CONSTRAINT animation_target_valid, DROP COLUMN request_id,
 DROP COLUMN prize_snapshot,DROP COLUMN rules_snapshot,DROP COLUMN prize_image_data,DROP COLUMN pool_size,
 DROP COLUMN animation_segments,DROP COLUMN animation_target,DROP COLUMN snapshot_sealed;
 ALTER TABLE prizes DROP CONSTRAINT prizes_stock,DROP COLUMN image_data,DROP COLUMN version,DROP COLUMN awarded_quantity;
 `);
}
