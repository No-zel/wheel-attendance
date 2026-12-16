import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Knex } from 'knex';
import {
  questionGameCommandSchema,
  answerLetters,
  questionPresetCommandSchema,
  questionPresetLimit,
  type QuestionPresetCommand,
  type QuestionGameCommand,
  type QuestionGameAdminState,
  type QuestionGameState,
} from '@wheel/shared';
import { lockEvent, assertEditable } from '../events/management.js';
import { eventRepository } from '../events/repository.js';
import { HttpError } from '../../middleware/errors.js';
import { audit } from '../../utils/audit.js';
import { questionGameRepository } from './repository.js';

export function questionGameService(db: Knex) {
  async function read(
    eventId: string,
    publicRead: boolean,
  ): Promise<QuestionGameAdminState | QuestionGameState> {
    return db.transaction(async (tx) => {
      await tx.raw('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const event = await eventRepository(tx).byId(eventId);
      if (!event || (publicRead && event.status !== 'active'))
        throw new HttpError(404, 'This event is unavailable.');
      const repo = questionGameRepository(tx),
        saved = await repo.state(eventId);
      const round = saved ? await repo.round(saved.round_id) : undefined;
      const now = await repo.now();
      const phase =
        saved?.phase === 'countdown' && saved.reveal_at && saved.reveal_at <= now
          ? 'revealed'
          : (saved?.phase ?? 'idle');
      const content = round?.content;
      const action =
        saved && ['question', 'choices'].includes(phase)
          ? await repo.action(eventId, saved.version)
          : undefined;
      const result: QuestionGameState = {
        choiceReveal:
          action?.input.type === 'next-choice' && saved && saved.visible_choices > 0
            ? { id: action.request_id, letter: answerLetters[saved.visible_choices - 1]! }
            : null,
        version: saved?.version ?? 0,
        serverTime: now.toISOString(),
        phase,
        question: phase !== 'idle' ? (content?.question ?? null) : null,
        answers:
          phase !== 'idle' && saved && saved.visible_choices > 0
            ? (content?.answers.slice(0, saved.visible_choices) ?? null)
            : null,
        correctAnswer: phase === 'revealed' ? (content?.correctAnswer ?? null) : null,
        revealAt: saved?.reveal_at?.toISOString() ?? null,
      };
      if (publicRead) return result;
      return {
        ...result,
        content: content ?? null,
        presets: {
          version: await repo.presetVersion(eventId),
          items: (await repo.presets(eventId)).map((preset) => ({
            id: preset.id,
            content: preset.content,
          })),
        },
        history: (await repo.history(eventId)).map((r) => ({ id: r.id, content: r.content })),
      };
    });
  }
  const state = (id: string) => read(id, false) as Promise<QuestionGameAdminState>;
  const publicState = (id: string) => read(id, true) as Promise<QuestionGameState>;
  async function execute(eventId: string, actor: string, raw: QuestionGameCommand) {
    const input = questionGameCommandSchema.parse(raw);
    await db.transaction(async (tx) => {
      const event = await lockEvent(tx, eventId),
        repo = questionGameRepository(tx);
      const existing = await repo.request(input.requestId);
      if (existing) {
        if (
          existing.event_id !== eventId ||
          existing.actor_id !== actor ||
          !isDeepStrictEqual(existing.input, input)
        )
          throw new HttpError(409, 'This request key belongs to another action.');
        return;
      }
      if (event.status !== 'active')
        throw new HttpError(409, 'Activate this event to run the question game.');
      const saved = await repo.state(eventId),
        version = saved?.version ?? 0;
      if (input.version !== version)
        throw new HttpError(409, 'The game changed. Review the latest state and try again.');
      const now = await repo.now();
      const phase =
        saved?.phase === 'countdown' && saved.reveal_at && saved.reveal_at <= now
          ? 'revealed'
          : (saved?.phase ?? 'idle');
      let next = saved ? { ...saved, version: version + 1 } : undefined;
      if (input.type === 'question') {
        if (phase === 'countdown')
          throw new HttpError(
            409,
            'Reveal the answer or clear the screen before starting another question.',
          );
        const id = randomUUID();
        await repo.addRound({ id, event_id: eventId, content: input.content });
        next = {
          event_id: eventId,
          round_id: id,
          phase: 'question',
          reveal_at: null,
          version: version + 1,
          visible_choices: 0,
        };
      } else {
        if (!next) throw new HttpError(409, 'Show a question first.');
        if (input.type === 'choices' || input.type === 'next-choice') {
          if (phase !== 'question')
            throw new HttpError(409, 'Choices can only be shown after the question.');
          next.visible_choices = input.type === 'choices' ? 4 : next.visible_choices + 1;
          next.phase = next.visible_choices === 4 ? 'choices' : 'question';
        } else if (input.type === 'countdown') {
          if (phase !== 'choices')
            throw new HttpError(409, 'Show the choices before starting the countdown.');
          next.phase = 'countdown';
          next.reveal_at = new Date(now.getTime() + input.seconds * 1000);
        } else if (input.type === 'reveal') {
          if (!['choices', 'countdown'].includes(phase))
            throw new HttpError(409, 'Show the choices before revealing the answer.');
          next.phase = 'revealed';
          next.reveal_at = now;
        } else {
          next.phase = 'idle';
          next.reveal_at = null;
          next.visible_choices = 0;
        }
      }
      await repo.save(next);
      await repo.addAction({
        request_id: input.requestId,
        event_id: eventId,
        actor_id: actor,
        input,
        version: version + 1,
      });
      await audit(tx, actor, eventId, 'question-game.' + input.type, 'event', eventId);
    });
    return state(eventId);
  }
  async function executePreset(eventId: string, actor: string, raw: QuestionPresetCommand) {
    const input = questionPresetCommandSchema.parse(raw);
    await db.transaction(async (tx) => {
      const event = await lockEvent(tx, eventId),
        repo = questionGameRepository(tx);
      const existing = await repo.presetRequest(input.requestId);
      if (existing) {
        if (
          existing.event_id !== eventId ||
          existing.actor_id !== actor ||
          !isDeepStrictEqual(existing.input, input)
        )
          throw new HttpError(409, 'This request key belongs to another action.');
        return;
      }
      assertEditable(event);
      const version = await repo.presetVersion(eventId);
      if (version !== input.version)
        throw new HttpError(
          409,
          'Question presets changed. Load the latest preset before saving your edits.',
        );
      const preset = input.type === 'import' ? undefined : await repo.preset(input.id);
      if (preset && preset.event_id !== eventId)
        throw new HttpError(404, 'Question preset not found.');
      if (input.type === 'remove') {
        if (!preset) throw new HttpError(404, 'Question preset not found.');
        await repo.removePreset(eventId, input.id);
      } else if (input.type === 'save' && preset) {
        await repo.updatePreset(eventId, input.id, input.content);
      } else {
        const questions = input.type === 'import' ? input.questions : [input.content];
        const available = questionPresetLimit - (await repo.presets(eventId)).length;
        if (questions.length > available)
          throw new HttpError(
            409,
            input.type === 'import'
              ? `Only ${available} preset slots are available for this event.`
              : `You can save up to ${questionPresetLimit} question presets per event.`,
          );
        // Rows share a creation timestamp, so assign IDs in the same order the list uses.
        const ids = input.type === 'import' ? questions.map(() => randomUUID()).sort() : [input.id];
        await repo.addPresets(
          questions.map((content, index) => ({ id: ids[index]!, event_id: eventId, content })),
        );
      }
      await repo.addPresetAction({
        request_id: input.requestId,
        event_id: eventId,
        actor_id: actor,
        input,
        version: version + 1,
      });
      await audit(
        tx,
        actor,
        eventId,
        'question-game.preset-' + input.type,
        input.type === 'import' ? 'event' : 'question-preset',
        input.type === 'import' ? eventId : input.id,
        input.type === 'import' ? { count: input.questions.length } : undefined,
      );
    });
    return state(eventId);
  }
  return { state, publicState, execute, executePreset };
}
