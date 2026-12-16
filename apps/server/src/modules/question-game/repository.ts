import type { Knex } from 'knex';
import type {
  GameQuestion,
  QuestionGameCommand,
  QuestionGamePhase,
  QuestionPresetCommand,
} from '@wheel/shared';
interface StateRow {
  event_id: string;
  round_id: string;
  phase: QuestionGamePhase;
  reveal_at: Date | null;
  version: number;
  visible_choices: number;
}
interface RoundRow {
  id: string;
  event_id: string;
  content: GameQuestion;
}
interface ActionRow {
  request_id: string;
  event_id: string;
  actor_id: string;
  input: QuestionGameCommand;
  version: number;
}
interface PresetActionRow extends Omit<ActionRow, 'input'> {
  input: QuestionPresetCommand;
}
export function questionGameRepository(db: Knex) {
  return {
    presets: (eventId: string) =>
      db<RoundRow>('question_game_presets')
        .where('event_id', eventId)
        .orderBy('created_at')
        .orderBy('id'),
    preset: (id: string) => db<RoundRow>('question_game_presets').where({ id }).first(),
    addPresets: (rows: RoundRow[]) =>
      db('question_game_presets').insert(
        rows.map((row) => ({ ...row, content: JSON.stringify(row.content) })),
      ),
    updatePreset: (eventId: string, id: string, content: GameQuestion) =>
      db('question_game_presets')
        .where({ event_id: eventId, id })
        .update({ content: JSON.stringify(content) }),
    removePreset: (eventId: string, id: string) =>
      db('question_game_presets').where({ event_id: eventId, id }).delete(),
    presetVersion: async (eventId: string) =>
      (
        await db<PresetActionRow>('question_game_preset_actions')
          .where('event_id', eventId)
          .orderBy('version', 'desc')
          .first()
      )?.version ?? 0,
    presetRequest: (id: string) =>
      db<PresetActionRow>('question_game_preset_actions').where('request_id', id).first(),
    addPresetAction: (row: PresetActionRow) =>
      db('question_game_preset_actions').insert({ ...row, input: JSON.stringify(row.input) }),
    state: (eventId: string) =>
      db<StateRow>('question_game_states').where('event_id', eventId).first(),
    action: (eventId: string, version: number) =>
      db<ActionRow>('question_game_actions').where({ event_id: eventId, version }).first(),
    round: (id: string) => db<RoundRow>('question_game_rounds').where({ id }).first(),
    history: (eventId: string) =>
      db<RoundRow>('question_game_rounds')
        .where('event_id', eventId)
        .orderBy('created_at', 'desc')
        .orderBy('id')
        .limit(30),
    request: (id: string) => db<ActionRow>('question_game_actions').where('request_id', id).first(),
    now: async (): Promise<Date> => (await db.raw('select clock_timestamp() as now')).rows[0].now,
    addRound: (row: RoundRow) =>
      db('question_game_rounds').insert({ ...row, content: JSON.stringify(row.content) }),
    save: (row: StateRow) => db('question_game_states').insert(row).onConflict('event_id').merge(),
    addAction: (row: ActionRow) =>
      db('question_game_actions').insert({ ...row, input: JSON.stringify(row.input) }),
  };
}
