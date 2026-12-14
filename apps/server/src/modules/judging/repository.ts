import type { Knex } from 'knex';
import type { JudgingSetup, JudgingStatus, JudgingBallot, JudgingRevealMode } from '@wheel/shared';
export interface ContestRow {
  audience_display: boolean;
  event_id: string;
  setup: JudgingSetup;
  status: JudgingStatus;
  reveal_mode: JudgingRevealMode;
  reveal_phase: 'teasing' | 'revealed';
  reveal_version: number;
  revealed_at: Date | null;
}
export interface JudgeRow {
  id: string;
  event_id: string;
  name: string;
  credential_hash: string;
}
export interface BallotRow extends JudgingBallot {
  event_id: string;
  judge_id: string;
}
export function judgingRepository(db: Knex) {
  return {
    lock: (id: string) => db('events').where({ id }).forUpdate().first(),
    contest: (eventId: string) =>
      db<ContestRow>('judging_contests').where({ event_id: eventId }).first(),
    judges: (eventId: string) =>
      db<JudgeRow>('judging_judges').where({ event_id: eventId }).orderBy('name'),
    judge: (eventId: string, id: string) =>
      db<JudgeRow>('judging_judges').where({ event_id: eventId, id }).first(),
    credential: (hash: string) =>
      db<JudgeRow>('judging_judges').where({ credential_hash: hash }).first(),
    // Keep the original persisted hundred-point units so immutable history needs no rewrite.
    ballots: async (eventId: string) =>
      (
        await db<BallotRow>('judging_ballots')
          .where({ event_id: eventId })
          .select('judge_id', 'contestant', 'scores')
      ).map((row) => ({ ...row, scores: row.scores.map((score) => score / 10) })),
    create: (eventId: string, setup: JudgingSetup) =>
      db('judging_contests').insert({ event_id: eventId, setup: JSON.stringify(setup) }),
    addJudge: (row: JudgeRow) => db('judging_judges').insert(row),
    rotate: (eventId: string, id: string, hash: string) =>
      db('judging_judges').where({ event_id: eventId, id }).update({ credential_hash: hash }),
    status: (eventId: string, status: JudgingStatus) =>
      db('judging_contests').where({ event_id: eventId }).update({ status }),
    reveal: (eventId: string, mode: JudgingRevealMode, phase: ContestRow['reveal_phase']) =>
      db('judging_contests')
        .where({ event_id: eventId })
        .update({
          status: 'published',
          reveal_mode: mode,
          reveal_phase: phase,
          audience_display: false,
          reveal_version: db.raw('reveal_version + 1'),
          revealed_at: phase === 'revealed' ? db.fn.now() : null,
        }),
    submit: (eventId: string, judgeId: string, ballot: JudgingBallot) =>
      db('judging_ballots').insert({
        event_id: eventId,
        judge_id: judgeId,
        contestant: ballot.contestant,
        scores: JSON.stringify(ballot.scores.map((score) => score * 10)),
      }),
  };
}
