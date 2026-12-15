import { isDeepStrictEqual } from 'node:util';
import type { Knex } from 'knex';
import {
  audienceCommandSchema,
  audienceVoteSchema,
  type AudienceCommand,
  type AudienceVote,
  type AudiencePublicState,
  type AudienceAdminState,
  type AudiencePhoneState,
} from '@wheel/shared';
import { HttpError } from '../../middleware/errors.js';
import { audit } from '../../utils/audit.js';
import { lockEvent } from '../events/management.js';
import { eventRepository } from '../events/repository.js';
import { judgingRepository } from '../judging/repository.js';
import { audienceRepository, nominationName, type PollRow } from './repository.js';

const duplicateVoteMessage = 'A vote is already recorded for this name.';

async function findVoter(
  repo: ReturnType<typeof audienceRepository>,
  eventId: string,
  employeeName: string,
) {
  const matches = await repo.employeeByName(eventId, employeeName);
  if (matches.length !== 1)
    throw new HttpError(
      400,
      'Enter your full name as registered, or ask the registration team for help.',
    );
  return matches[0]!.id;
}

export async function audiencePublic(
  db: Knex,
  eventId: string,
  display: boolean,
): Promise<AudiencePublicState> {
  const poll = await audienceRepository(db).poll(eventId);
  return {
    status: poll?.status ?? 'draft',
    phase: display ? (poll?.reveal_phase ?? 'hidden') : 'hidden',
    version: poll?.version ?? 0,
    display,
    revealedAt:
      display && poll?.reveal_phase === 'revealed'
        ? (poll.revealed_at?.toISOString() ?? null)
        : null,
    winners:
      display && poll?.reveal_phase === 'revealed'
        ? poll.results.map((r) => ({ name: r.name, votes: r.votes }))
        : [],
  };
}
export async function audienceAdmin(
  db: Knex,
  eventId: string,
  display: boolean,
): Promise<AudienceAdminState> {
  return {
    ...(await audiencePublic(db, eventId, display)),
    nominations:
      (await audienceRepository(db).poll(eventId))?.nominations.map(nominationName) ?? [],
    totalVotes: await audienceRepository(db).count(eventId),
  };
}
export function audienceVotingService(db: Knex) {
  async function active(tx: Knex, eventId: string) {
    const event = await lockEvent(tx, eventId);
    if (event.status !== 'active') throw new HttpError(409, 'Select an active event.');
    return event;
  }
  async function openBallot(tx: Knex, code: string) {
    const event = await eventRepository(tx).byCode(code);
    const repo = audienceRepository(tx);
    const poll = event && (await repo.poll(event.id));
    if (!event || poll?.status !== 'open') throw new HttpError(404, 'Voting is unavailable.');
    return { event, poll, repo };
  }
  return {
    candidates(eventId: string, name: string) {
      return audienceRepository(db).candidates(eventId, name);
    },
    async employees(code: string, name: string) {
      return db.transaction(
        async (tx) => {
          const { event, repo } = await openBallot(tx, code);
          return (await repo.employees(event.id, name.replace(/\s+/g, ' '))).map((row) => row.name);
        },
        { isolationLevel: 'repeatable read', readOnly: true },
      );
    },
    async checkVoter(code: string, employeeName: string) {
      await db.transaction(
        async (tx) => {
          const { event, repo } = await openBallot(tx, code);
          const participantId = await findVoter(repo, event.id, employeeName);
          if (await repo.vote(event.id, participantId))
            throw new HttpError(409, duplicateVoteMessage);
        },
        { isolationLevel: 'repeatable read', readOnly: true },
      );
    },
    async photo(code: string, index: number) {
      return db.transaction(
        async (tx) => {
          const { event, poll, repo } = await openBallot(tx, code);
          const nomination = poll.nominations[index];
          if (!nomination || typeof nomination === 'string' || !nomination.hasPhoto)
            throw new HttpError(404, 'Nominee photo not found.');
          const photo = await repo.nomineePhoto(event.id, nomination.participantId);
          if (!photo) throw new HttpError(404, 'Nominee photo not found.');
          return photo.photo_data;
        },
        { isolationLevel: 'repeatable read', readOnly: true },
      );
    },
    async command(eventId: string, actor: string, raw: AudienceCommand) {
      const input = audienceCommandSchema.parse(raw);
      await db.transaction(async (tx) => {
        await active(tx, eventId);
        const repo = audienceRepository(tx),
          contest = await judgingRepository(tx).contest(eventId);
        if (!contest) throw new HttpError(404, 'Create a dance contest first.');
        const existing = await repo.action(input.requestId);
        if (existing) {
          if (
            existing.event_id !== eventId ||
            existing.actor_id !== actor ||
            !isDeepStrictEqual(existing.input, input)
          )
            throw new HttpError(409, 'This request key belongs to another action.');
          return;
        }
        const poll: PollRow = (await repo.poll(eventId)) ?? {
          event_id: eventId,
          status: 'draft',
          reveal_phase: 'hidden',
          version: 0,
          results: [],
          nominations: [],
          revealed_at: null,
        };
        if (input.version !== poll.version)
          throw new HttpError(409, 'Audience voting changed. Refresh and try again.');
        if (input.action === 'nominate' || input.action === 'remove-nominee') {
          if (poll.status !== 'draft')
            throw new HttpError(409, 'Nominations are locked once voting opens.');
          if (input.action === 'remove-nominee') {
            if (input.nomination >= poll.nominations.length)
              throw new HttpError(400, 'Choose a valid nominee.');
            poll.nominations.splice(input.nomination, 1);
          } else {
            const nominee = await repo.nominee(eventId, input.participantId);
            if (!nominee) throw new HttpError(400, 'Choose an active participant in this event.');
            if (poll.nominations.length >= 50) throw new HttpError(409, 'Add up to 50 nominees.');
            if (
              poll.nominations.some(
                (entry) =>
                  nominationName(entry).toLowerCase() === nominee.name.toLowerCase() ||
                  (typeof entry !== 'string' && entry.participantId === input.participantId),
              )
            )
              throw new HttpError(409, 'A nominee with this name is already on the ballot.');
            poll.nominations.push({
              name: nominee.name,
              participantId: input.participantId,
              hasPhoto: false,
            });
          }
        } else if (input.action === 'open') {
          if (poll.status !== 'draft')
            throw new HttpError(409, 'Audience voting can only be opened once.');
          if (!poll.nominations.length)
            throw new HttpError(409, 'Save at least one nomination before opening voting.');
          const participantIds = poll.nominations.flatMap((entry) =>
            typeof entry === 'string' ? [] : [entry.participantId],
          );
          if (participantIds.length) {
            if (
              (await repo.activeNominees(eventId, participantIds)).length !== participantIds.length
            )
              throw new HttpError(
                409,
                'Remove nominees who are no longer active participants before opening voting.',
              );
            const photos = await repo.publishPhotos(eventId, participantIds);
            poll.nominations = poll.nominations.map((entry) =>
              typeof entry === 'string'
                ? entry
                : { ...entry, hasPhoto: photos.has(entry.participantId) },
            );
          }
          poll.status = 'open';
        } else if (input.action === 'close') {
          if (poll.status !== 'open') throw new HttpError(409, 'Audience voting is not open.');
          const totals = await repo.totals(eventId),
            highest = Math.max(0, ...totals.map((t) => t.votes));
          if (!highest)
            throw new HttpError(409, 'Record at least one audience vote before closing.');
          poll.results = totals
            .filter((t) => t.votes === highest)
            .sort((a, b) => a.contestant - b.contestant)
            .map((t) => ({
              name: nominationName(poll.nominations[t.contestant]!),
              votes: t.votes,
            }));
          poll.status = 'closed';
        } else {
          if (poll.status !== 'closed' || !['closed', 'published'].includes(contest.status))
            throw new HttpError(
              409,
              'Close audience voting and finalize judging before revealing Best Dancer.',
            );
          if (input.displayVersion !== contest.reveal_version)
            throw new HttpError(
              409,
              'The display changed. Review the latest result and try again.',
            );
          if (
            input.action === 'reveal' &&
            (!contest.audience_display || poll.reveal_phase !== 'teasing')
          )
            throw new HttpError(409, 'Tease Best Dancer before revealing the winner.');
          poll.reveal_phase = input.action === 'tease' ? 'teasing' : 'revealed';
          poll.revealed_at = input.action === 'reveal' ? await repo.now() : null;
          await repo.display(eventId);
        }
        poll.version++;
        await repo.savePoll(poll);
        await repo.addAction({
          event_id: eventId,
          request_id: input.requestId,
          actor_id: actor,
          input,
          version: poll.version,
        });
        await audit(tx, actor, eventId, 'audience.' + input.action, 'event', eventId);
      });
    },
    async phone(code?: string, receiptEventId?: string): Promise<AudiencePhoneState> {
      return db.transaction(
        async (tx) => {
          const events = eventRepository(tx);
          const event = await (code ? events.byCode(code) : events.active());
          if (!event) throw new HttpError(404, 'This event is unavailable.');
          const poll = await audienceRepository(tx).poll(event.id);
          return {
            eventCode: event.code,
            status: poll?.status ?? 'draft',
            nominations:
              poll?.status === 'open'
                ? poll.nominations.map((entry, index) => ({
                    name: nominationName(entry),
                    photoUrl:
                      typeof entry !== 'string' && entry.hasPhoto
                        ? `/api/public/audience-voting/${encodeURIComponent(event.code)}/nominees/${index}/photo`
                        : null,
                  }))
                : [],
            recorded: receiptEventId === event.id,
          };
        },
        { isolationLevel: 'repeatable read', readOnly: true },
      );
    },
    async vote(code: string, raw: AudienceVote) {
      const input = audienceVoteSchema.parse(raw);
      return db.transaction(async (tx) => {
        const current = await eventRepository(tx).byCode(code);
        if (!current) throw new HttpError(404, 'This event is unavailable.');
        const event = await active(tx, current.id);
        if (event.code !== code) throw new HttpError(404, 'This event is unavailable.');
        const repo = audienceRepository(tx);
        const participantId = await findVoter(repo, event.id, input.employeeName);
        const duplicate = await repo.voteRequest(input.requestId);
        if (duplicate) {
          if (
            duplicate.event_id !== event.id ||
            duplicate.participant_id !== participantId ||
            duplicate.contestant !== input.nomination
          )
            throw new HttpError(409, 'This request key belongs to another vote.');
          return event.id;
        }
        if (await repo.vote(event.id, participantId))
          throw new HttpError(409, duplicateVoteMessage);
        const poll = await repo.poll(event.id);
        if (poll?.status !== 'open') throw new HttpError(409, 'Audience voting is not open.');
        if (!poll.nominations[input.nomination])
          throw new HttpError(400, 'Choose a valid nomination.');
        await repo.addVote({
          event_id: event.id,
          participant_id: participantId,
          contestant: input.nomination,
          request_id: input.requestId,
        });
        await audit(tx, null, event.id, 'audience.vote-submitted', 'event', event.id);
        return event.id;
      });
    },
  };
}
