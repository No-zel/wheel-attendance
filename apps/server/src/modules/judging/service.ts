import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import {
  judgingResults,
  judgingBallotSchema,
  judgingRevealResults,
  judgingRevealSchema,
  type JudgeState,
  type JudgingBallot,
  type JudgingSetup,
  type JudgingState,
  type JudgingPublicState,
} from '@wheel/shared';
import { HttpError } from '../../middleware/errors.js';
import { audit } from '../../utils/audit.js';
import { eventRepository } from '../events/repository.js';
import { judgingRepository } from './repository.js';
import { audienceAdmin } from '../audience-voting/service.js';

export interface JudgeAccess {
  eventId: string;
  judgeId: string;
  hash: string;
}
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export function judgingService(db: Knex) {
  async function locked<T>(eventId: string, run: (tx: Knex) => Promise<T>) {
    return db.transaction(async (tx) => {
      const event = await judgingRepository(tx).lock(eventId);
      if (!event || event.status !== 'active') throw new HttpError(409, 'Select an active event.');
      return run(tx);
    });
  }
  async function state(eventId: string, publicRead = false): Promise<JudgingState | null> {
    return db.transaction(
      async (tx) => {
        if (publicRead && (await eventRepository(tx).byId(eventId))?.status !== 'active')
          throw new HttpError(404, 'This event is unavailable.');
        const repo = judgingRepository(tx),
          contest = await repo.contest(eventId);
        if (!contest) return null;
        const judges = await repo.judges(eventId),
          ballots = await repo.ballots(eventId),
          results = ['closed', 'published'].includes(contest.status)
            ? judgingResults(contest.setup, ballots, judges.length)
            : [];
        return {
          audience: await audienceAdmin(tx, eventId, contest.audience_display),
          title: contest.setup.title,
          status: contest.status,
          contestants: contest.setup.contestants,
          criteria: contest.setup.criteria,
          judges: judges.map((j) => ({
            id: j.id,
            name: j.name,
            submitted: ballots.filter((b) => b.judge_id === j.id).length,
          })),
          results:
            !contest.audience_display && contest.reveal_phase === 'revealed'
              ? judgingRevealResults(results, contest.reveal_mode)
              : [],
          availableRanks: [...new Set(results.map((result) => result.rank))],
          reveal: {
            mode: contest.reveal_mode,
            phase: contest.reveal_phase,
            version: contest.reveal_version,
            revealedAt: contest.revealed_at?.toISOString() ?? null,
          },
        };
      },
      { isolationLevel: 'repeatable read', readOnly: true },
    );
  }
  async function verify(tx: Knex, access?: JudgeAccess) {
    if (!access) throw new HttpError(401, 'Scan your private judge QR code to continue.');
    const judge = await judgingRepository(tx).judge(access.eventId, access.judgeId);
    const event = await eventRepository(tx).byId(access.eventId);
    if (!judge || judge.credential_hash !== access.hash || event?.status !== 'active')
      throw new HttpError(401, 'This judge link is no longer available.');
    return judge;
  }
  return {
    state,
    async reveal(eventId: string, actor: string, raw: unknown) {
      const input = judgingRevealSchema.parse(raw);
      return locked(eventId, async (tx) => {
        const repo = judgingRepository(tx),
          contest = await repo.contest(eventId);
        if (!contest || !['closed', 'published'].includes(contest.status))
          throw new HttpError(409, 'Finalize judging before revealing results.');
        if (contest.reveal_version !== input.version)
          throw new HttpError(409, 'The display changed. Review the current reveal and try again.');
        const results = judgingResults(
          contest.setup,
          await repo.ballots(eventId),
          (await repo.judges(eventId)).length,
        );
        if (!judgingRevealResults(results, input.mode).length)
          throw new HttpError(
            409,
            'There is no contestant at this rank. Equal scores share a rank.',
          );
        const phase = input.action === 'tease' ? 'teasing' : 'revealed';
        if (input.mode === 'all' && phase === 'teasing')
          throw new HttpError(400, 'Full results do not have a teaser.');
        if (
          !contest.audience_display &&
          contest.reveal_mode === input.mode &&
          contest.reveal_phase === phase
        )
          return;
        if (
          phase === 'revealed' &&
          input.mode !== 'all' &&
          (contest.reveal_mode !== input.mode || contest.reveal_phase !== 'teasing')
        )
          throw new HttpError(409, 'Start the teaser for this place before revealing its winner.');
        await repo.reveal(eventId, input.mode, phase);
        await audit(
          tx,
          actor,
          eventId,
          phase === 'teasing' ? 'judging.teased' : 'judging.revealed',
          'event',
          eventId,
          {
            mode: input.mode,
            phase,
            version: input.version + 1,
          },
        );
      });
    },
    async create(eventId: string, actor: string, setup: JudgingSetup) {
      return locked(eventId, async (tx) => {
        const repo = judgingRepository(tx);
        if (await repo.contest(eventId))
          throw new HttpError(409, 'This event already has a contest.');
        await repo.create(eventId, setup);
        for (const name of setup.judges) {
          await repo.addJudge({
            id: randomUUID(),
            event_id: eventId,
            name,
            credential_hash: hashToken(randomBytes(32).toString('hex')),
          });
        }
        await audit(tx, actor, eventId, 'judging.created', 'event', eventId);
      });
    },
    async invite(eventId: string, judgeId: string, actor: string) {
      return locked(eventId, async (tx) => {
        const repo = judgingRepository(tx),
          contest = await repo.contest(eventId);
        if (
          !contest ||
          !['draft', 'open'].includes(contest.status) ||
          !(await repo.judge(eventId, judgeId))
        )
          throw new HttpError(409, 'Judge invitations are unavailable.');
        const token = randomBytes(32).toString('hex');
        await repo.rotate(eventId, judgeId, hashToken(token));
        await audit(tx, actor, eventId, 'judging.invitation_rotated', 'judge', judgeId);
        return { token };
      });
    },
    async transition(eventId: string, actor: string, action: 'open' | 'close' | 'publish') {
      return locked(eventId, async (tx) => {
        const repo = judgingRepository(tx),
          contest = await repo.contest(eventId);
        const expected = { open: 'draft', close: 'open', publish: 'closed' };
        if (!contest || contest.status !== expected[action])
          throw new HttpError(409, 'Contest status changed. Refresh and try again.');
        if (action === 'close') {
          const judges = await repo.judges(eventId),
            ballots = await repo.ballots(eventId);
          if (ballots.length !== judges.length * contest.setup.contestants.length)
            throw new HttpError(
              409,
              'Every judge must submit every contestant scorecard before closing.',
            );
        }
        if (action === 'publish') await repo.reveal(eventId, 'all', 'revealed');
        else
          await repo.status(
            eventId,
            { open: 'open', close: 'closed', publish: 'published' }[action] as
              'open' | 'closed' | 'published',
          );
        await audit(tx, actor, eventId, `judging.${action}`, 'event', eventId);
      });
    },
    async exchange(token: string): Promise<JudgeAccess> {
      const hash = hashToken(token),
        judge = await judgingRepository(db).credential(hash);
      if (!judge)
        throw new HttpError(401, 'Invalid judge invitation. Ask the organizer for a new QR code.');
      const access = { eventId: judge.event_id, judgeId: judge.id, hash };
      await verify(db, access);
      return access;
    },
    async judgeState(access?: JudgeAccess): Promise<JudgeState> {
      return db.transaction(
        async (tx) => {
          const judge = await verify(tx, access),
            repo = judgingRepository(tx),
            contest = (await repo.contest(judge.event_id))!;
          return {
            title: contest.setup.title,
            status: contest.status,
            name: judge.name,
            contestants: contest.setup.contestants,
            criteria: contest.setup.criteria,
            ballots: (await repo.ballots(judge.event_id))
              .filter((b) => b.judge_id === judge.id)
              .map((b) => ({ contestant: b.contestant, scores: b.scores })),
          };
        },
        { isolationLevel: 'repeatable read', readOnly: true },
      );
    },
    async submit(access: JudgeAccess | undefined, ballot: JudgingBallot) {
      if (!access) throw new HttpError(401, 'Scan your judge QR code.');
      ballot = judgingBallotSchema.parse(ballot);
      return locked(access.eventId, async (tx) => {
        const judge = await verify(tx, access),
          repo = judgingRepository(tx),
          contest = (await repo.contest(access.eventId))!;
        const existing = (await repo.ballots(access.eventId)).find(
          (b) => b.judge_id === judge.id && b.contestant === ballot.contestant,
        );
        if (existing) {
          if (JSON.stringify(existing.scores) === JSON.stringify(ballot.scores)) return;
          throw new HttpError(409, 'This scorecard has already been submitted and is locked.');
        }
        if (contest.status !== 'open') throw new HttpError(409, 'Judging is not open.');
        if (
          !contest.setup.contestants[ballot.contestant] ||
          ballot.scores.length !== contest.setup.criteria.length
        )
          throw new HttpError(400, 'Complete all criteria for a valid contestant.');
        await repo.submit(access.eventId, judge.id, ballot);
        await audit(tx, null, access.eventId, 'judging.score_submitted', 'judge', judge.id, {
          contestant: ballot.contestant,
        });
      });
    },
    async publicState(code?: string): Promise<JudgingPublicState> {
      const events = eventRepository(db);
      const event = await (code ? events.byCode(code) : events.active());
      if (!event) throw new HttpError(404, 'This event is unavailable.');
      const current = await state(event.id, true);
      if (!current) throw new HttpError(404, 'No dance contest is configured.');
      return {
        eventCode: event.code,
        audience: {
          status: current.audience.status,
          phase: current.audience.phase,
          version: current.audience.version,
          display: current.audience.display,
          revealedAt: current.audience.revealedAt,
          winners: current.audience.winners,
        },
        title: current.title,
        status: current.status,
        results: current.status === 'published' ? current.results : [],
        reveal: current.reveal,
      };
    },
  };
}
