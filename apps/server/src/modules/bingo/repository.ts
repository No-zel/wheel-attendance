import type { Knex } from 'knex';
import type { BingoPattern, BingoCommand } from '@wheel/shared';

interface RoundRow {
  id: string;
  event_id: string;
  number: number;
  pattern: BingoPattern;
}
interface CallRow {
  id: string;
  round_id: string;
  number: number;
  ordinal: number;
  created_at: Date;
}
interface WinnerRow {
  id: string;
  round_id: string;
  name: string;
  card_label: string;
  last_ball: number;
  created_at: Date;
}
interface ActionRow {
  request_id: string;
  event_id: string;
  actor_id: string;
  input: BingoCommand;
  version: number;
}
export function bingoRepository(db: Knex) {
  return {
    round: (eventId: string) =>
      db<RoundRow>('bingo_rounds').where('event_id', eventId).orderBy('number', 'desc').first(),
    calls: (roundId: string) =>
      db<CallRow>('bingo_calls').where('round_id', roundId).orderBy('ordinal'),
    version: async (eventId: string) =>
      (
        await db<ActionRow>('bingo_actions')
          .where('event_id', eventId)
          .orderBy('version', 'desc')
          .first()
      )?.version ?? 0,
    request: (requestId: string) =>
      db<ActionRow>('bingo_actions').where('request_id', requestId).first(),
    winners: (eventId: string) =>
      db<WinnerRow>('bingo_winners as w')
        .join('bingo_rounds as r', 'r.id', 'w.round_id')
        .where('r.event_id', eventId)
        .select('w.*', 'r.number as roundNumber', 'r.pattern')
        .orderBy('r.number', 'desc')
        .orderBy('w.created_at', 'desc')
        .orderBy('w.id')
        .limit(100) as unknown as Promise<
        (WinnerRow & { roundNumber: number; pattern: BingoPattern })[]
      >,
    addRound: (row: RoundRow) =>
      db('bingo_rounds').insert({ ...row, pattern: JSON.stringify(row.pattern) }),
    addCall: (row: Omit<CallRow, 'created_at'>) => db('bingo_calls').insert(row),
    addWinner: (row: Omit<WinnerRow, 'created_at'>) => db('bingo_winners').insert(row),
    addAction: (row: ActionRow) =>
      db('bingo_actions').insert({ ...row, input: JSON.stringify(row.input) }),
  };
}
