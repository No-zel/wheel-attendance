import type { Knex } from 'knex';
import type { NamePickerDecision } from '@wheel/shared';

export interface PickerListRow {
  spin_duration_ms: number;
  event_id: string;
  list_id: string;
  title: string;
  names: string[];
  remove_picked: boolean;
  version: number;
}
export interface PickerDrawRow {
  id: string;
  event_id: string;
  list_id: string;
  request_id: string;
  list_version: number;
  initiated_by: string;
  names: string[];
  winner_ordinal: number;
  animation_target: number;
  starts_at: Date;
  reveal_at: Date;
  pick_decision: NamePickerDecision | null;
}
export function namePickerRepository(db: Knex) {
  return {
    removed: async (eventId: string, listId: string): Promise<string[]> =>
      (
        await db('name_picker_removals as r')
          .join('name_picker_draws as d', 'd.id', 'r.draw_id')
          .where({ 'd.event_id': eventId, 'd.list_id': listId })
          .select('d.names', 'd.winner_ordinal')
      ).map((row) => row.names[row.winner_ordinal]),
    remove: (drawId: string) => db('name_picker_removals').insert({ draw_id: drawId }),
    now: async () => (await db.raw('SELECT clock_timestamp() AS now')).rows[0].now as Date,
    list: (eventId: string) =>
      db<PickerListRow>('name_picker_lists').where('event_id', eventId).first(),
    save: (row: PickerListRow) =>
      db('name_picker_lists')
        .insert({ ...row, names: JSON.stringify(row.names) })
        .onConflict('event_id')
        .merge(),
    latest: (eventId: string) =>
      db<PickerDrawRow>('name_picker_draws')
        .where('event_id', eventId)
        .orderBy('starts_at', 'desc')
        .orderBy('id', 'desc')
        .first(),
    request: (id: string) => db<PickerDrawRow>('name_picker_draws').where('request_id', id).first(),
    draws: (eventId: string, listId: string) =>
      db<PickerDrawRow>('name_picker_draws')
        .where({ event_id: eventId, list_id: listId })
        .orderBy('starts_at', 'desc')
        .orderBy('id', 'desc'),
    history: (eventId: string, now: Date) =>
      db<PickerDrawRow>('name_picker_draws')
        .where('event_id', eventId)
        .where('reveal_at', '<=', now)
        .orderBy('starts_at', 'desc')
        .orderBy('id', 'desc')
        .limit(50),
    insert: (row: PickerDrawRow) =>
      db('name_picker_draws').insert({ ...row, names: JSON.stringify(row.names) }),
  };
}
