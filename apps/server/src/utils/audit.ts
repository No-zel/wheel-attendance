import type { Knex } from 'knex';
export async function audit(
  tx: Knex,
  actorId: string | null,
  eventId: string | null,
  action: string,
  entity: string,
  id: string,
  details: unknown = {},
  reason?: string,
) {
  await tx('audit_logs').insert({
    actor_id: actorId,
    event_id: eventId,
    action,
    entity_type: entity,
    entity_id: id,
    details: JSON.stringify(details),
    reason: reason ?? null,
  });
}
