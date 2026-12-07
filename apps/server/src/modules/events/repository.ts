import type { Knex } from 'knex';
import { SPIN_DURATION_MS, type EventSummary, type PublicEvent } from '@wheel/shared';
export interface EventRow {
  id: string;
  code: string;
  name: string;
  starts_at: Date;
  venue: string;
  description: string;
  theme: string;
  status: EventSummary['status'];
  registration_open: boolean;
  self_service_enabled: boolean;
  present_only: boolean;
  exclude_previous_winners: boolean;
  eligible_department_id: string | null;
  require_confirmation: boolean;
  spin_duration_ms: number;
  logo_data: Buffer | null;
  version: number;
  preview_prize_id: string | null;
  preview_requested_at: Date | null;
}
export const eventSummary = (e: EventRow): EventSummary => ({
  id: e.id,
  code: e.code,
  name: e.name,
  startsAt: e.starts_at.toISOString(),
  venue: e.venue,
  description: e.description,
  theme: e.theme,
  status: e.status,
  registrationOpen: e.registration_open,
  selfServiceEnabled: e.self_service_enabled,
  logoUrl: e.logo_data ? `/api/events/${e.id}/logo` : null,
  presentOnly: e.present_only,
  excludePreviousWinners: e.exclude_previous_winners,
  eligibleDepartmentId: e.eligible_department_id,
  requireConfirmation: e.require_confirmation,
  // The fixed presentation duration also applies to events saved with older timings.
  spinDurationMs: SPIN_DURATION_MS,
  version: e.version,
});
export const publicEvent = (e: EventRow): PublicEvent => ({
  code: e.code,
  name: e.name,
  startsAt: e.starts_at.toISOString(),
  venue: e.venue,
  description: e.description,
  registrationOpen: e.registration_open,
  selfServiceEnabled: e.self_service_enabled,
  logoUrl: e.logo_data ? `/api/public/events/${e.code}/logo` : null,
  theme: e.theme,
});
export function eventRepository(db: Knex) {
  return {
    list: () => db<EventRow>('events').orderBy('starts_at', 'desc'),
    byId: (id: string) => db<EventRow>('events').where({ id }).first(),
    active: () => db<EventRow>('events').where('status', 'active').first(),
    byCode: (code: string) => db<EventRow>('events').where({ code, status: 'active' }).first(),
  };
}
