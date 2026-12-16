import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import supertest from 'supertest';
import type { QuestionGameCommand, QuestionPresetCommand, GameQuestion } from '@wheel/shared';
import { readEnv } from '../src/config/env.js';
import { createDb, migrationConfig } from '../src/database/db.js';
import { seedDevelopment } from '../src/database/seeds/development.js';
import { createApplication } from '../src/app.js';
import { questionGameService } from '../src/modules/question-game/service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test') || url === process.env.DATABASE_URL)
  throw new Error('A dedicated _test PostgreSQL database is required.');
const schema = `wheel_questions_${randomUUID().replaceAll('-', '')}`,
  owner = createDb(url),
  scoped = new URL(url);
scoped.searchParams.set('options', `-csearch_path=${schema}`);
const db = createDb(scoped.toString()),
  password = randomBytes(24).toString('hex');
const service = questionGameService(db);
let app: ReturnType<typeof createApplication>, eventId: string, actor: string, code: string;
before(async () => {
  await owner.raw(`CREATE SCHEMA ${schema}`);
  await db.migrate.latest(migrationConfig);
  await seedDevelopment(
    db,
    {
      NODE_ENV: 'test',
      SEED_ADMIN_EMAIL: 'admin@example.test',
      SEED_ADMIN_PASSWORD: password,
      SEED_STAFF_EMAIL: 'staff@example.test',
      SEED_STAFF_PASSWORD: password,
    },
    10,
  );
  const event = await db('events').first();
  eventId = event.id;
  code = event.code;
  actor = (await db('users').where('role', 'admin').first()).id;
  app = createApplication(
    readEnv({
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_URL: scoped.toString(),
      SESSION_SECRET: randomBytes(48).toString('hex'),
    }),
    db,
  );
});
after(async () => {
  if (app) await app.close();
  await db.destroy();
  await owner.raw(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await owner.destroy();
});
const content: GameQuestion = {
  question: 'Which planet is known as the Red Planet?',
  answers: ['Venus', 'Mars', 'Jupiter', 'Saturn'],
  correctAnswer: 'B',
};
type Action = QuestionGameCommand extends infer C
  ? C extends QuestionGameCommand
    ? Omit<C, 'version' | 'requestId'>
    : never
  : never;
async function command(input: Action) {
  return service.execute(eventId, actor, {
    ...input,
    requestId: randomUUID(),
    version: (await service.state(eventId)).version,
  });
}
test('multiple presets persist before any live question; retries, stale writes and event boundaries are enforced', async () => {
  const id = randomUUID(),
    secondId = randomUUID();
  const save: QuestionPresetCommand = {
    type: 'save',
    id,
    content,
    version: 0,
    requestId: randomUUID(),
  };
  await Promise.all([
    service.executePreset(eventId, actor, save),
    service.executePreset(eventId, actor, save),
  ]);
  const saved = await questionGameService(db).state(eventId);
  assert.equal(saved.presets.version, 1);
  assert.deepEqual(saved.presets.items, [{ id, content }]);
  assert.equal(saved.version, 0);
  assert.equal(saved.phase, 'idle');
  assert.equal(saved.content, null);
  assert.deepEqual(saved.history, []);
  const second: QuestionPresetCommand = {
    ...save,
    id: secondId,
    content: { ...content, question: 'Second preset' },
    version: 1,
    requestId: randomUUID(),
  };
  await service.executePreset(eventId, actor, second);
  assert.equal((await service.state(eventId)).presets.items.length, 2);
  await assert.rejects(
    service.executePreset(eventId, actor, { ...save, requestId: randomUUID() }),
    /presets changed/,
  );
  await assert.rejects(
    service.executePreset(eventId, actor, {
      ...save,
      content: { ...content, question: 'Changed request' },
    }),
    /another action/,
  );
  const update: QuestionPresetCommand = {
    ...save,
    version: 2,
    requestId: randomUUID(),
    content: { ...content, question: 'Updated preset' },
  };
  await service.executePreset(eventId, actor, update);
  const remove: QuestionPresetCommand = { type: 'remove', id, version: 3, requestId: randomUUID() };
  await Promise.all([
    service.executePreset(eventId, actor, remove),
    service.executePreset(eventId, actor, remove),
  ]);
  await service.executePreset(eventId, actor, save);
  assert.deepEqual(
    (await service.state(eventId)).presets.items.map((p) => p.id),
    [secondId],
  );
  await assert.rejects(
    service.executePreset(eventId, actor, {
      ...update,
      version: 4,
      requestId: randomUUID(),
      content: { ...content, answers: ['', 'B', 'C', 'D'] },
    }),
  );
  const [other] = await db('events')
    .insert({ code: 'question-presets-draft', name: 'Draft preparation', starts_at: new Date() })
    .returning('id');
  assert.equal((await service.state(other.id)).presets.version, 0);
  await assert.rejects(
    service.executePreset(other.id, actor, { ...second, version: 0, requestId: randomUUID() }),
    /not found/,
  );
  const draftInput: QuestionPresetCommand = {
    ...save,
    id: randomUUID(),
    version: 0,
    requestId: randomUUID(),
  };
  await service.executePreset(other.id, actor, draftInput);
  assert.equal((await service.state(other.id)).presets.items.length, 1);
  await db('events').where('id', other.id).update({ status: 'archived' });
  await assert.rejects(
    service.executePreset(other.id, actor, { ...draftInput, version: 1, requestId: randomUUID() }),
    /Archived events/,
  );
});

test('question, choices and answer stay private until their stages; manual reveals and history persist', async () => {
  assert.equal((await service.publicState(eventId)).phase, 'idle');
  await assert.rejects(command({ type: 'countdown', seconds: 10 }), /Show a question/);
  const shown = await command({ type: 'question', content });
  assert.equal(shown.content!.correctAnswer, 'B');
  const publicQuestion = await service.publicState(eventId);
  assert.equal(publicQuestion.question, content.question);
  assert.equal(publicQuestion.answers, null);
  assert.equal(publicQuestion.correctAnswer, null);
  assert.deepEqual(Object.keys(publicQuestion).sort(), [
    'answers',
    'choiceReveal',
    'correctAnswer',
    'phase',
    'question',
    'revealAt',
    'serverTime',
    'version',
  ]);
  await assert.rejects(command({ type: 'reveal' }), /Show the choices/);
  await assert.rejects(command({ type: 'countdown', seconds: 10 }), /Show the choices/);
  await command({ type: 'choices' });
  assert.deepEqual((await service.publicState(eventId)).answers, content.answers);
  assert.equal((await service.publicState(eventId)).correctAnswer, null);
  await command({ type: 'countdown', seconds: 120 });
  const pending = await questionGameService(db).publicState(eventId);
  assert.equal(pending.phase, 'countdown');
  assert.equal(pending.correctAnswer, null);
  assert.ok(Date.parse(pending.revealAt!) > Date.parse(pending.serverTime));
  await assert.rejects(command({ type: 'question', content }), /Reveal the answer or clear/);
  await command({ type: 'reveal' });
  const revealed = await questionGameService(db).publicState(eventId);
  assert.equal(revealed.phase, 'revealed');
  assert.equal(revealed.correctAnswer, 'B');
  await command({ type: 'clear' });
  const cleared = await service.publicState(eventId);
  assert.equal(cleared.phase, 'idle');
  assert.equal(cleared.question, null);
  assert.equal(cleared.answers, null);
  assert.equal(cleared.correctAnswer, null);
  assert.equal((await service.state(eventId)).history.length, 1);
});
test('event locks serialize actions; request retries deduplicate and stale edits are rejected', async () => {
  const input: QuestionGameCommand = {
    type: 'question',
    content,
    version: (await service.state(eventId)).version,
    requestId: randomUUID(),
  };
  await Promise.all([
    service.execute(eventId, actor, input),
    service.execute(eventId, actor, input),
  ]);
  assert.equal((await service.state(eventId)).version, input.version + 1);
  assert.equal((await service.state(eventId)).history.length, 2);
  await assert.rejects(
    service.execute(eventId, actor, { ...input, content: { ...content, correctAnswer: 'A' } }),
    /another action/,
  );
  await assert.rejects(
    service.execute(eventId, actor, { ...input, requestId: randomUUID() }),
    /game changed/,
  );
  const choices: QuestionGameCommand = {
    type: 'choices',
    version: input.version + 1,
    requestId: randomUUID(),
  };
  const results = await Promise.allSettled([
    service.execute(eventId, actor, choices),
    service.execute(eventId, actor, { ...choices, requestId: randomUUID() }),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal((await service.state(eventId)).phase, 'choices');
  // A late retry cannot revert a later stage or create another question.
  await service.execute(eventId, actor, input);
  assert.equal((await service.state(eventId)).phase, 'choices');
  await assert.rejects(command({ type: 'countdown', seconds: 121 }));
  await assert.rejects(
    command({ type: 'question', content: { ...content, answers: ['', 'B', 'C', 'D'] } }),
  );
});
test('server deadline survives service recreation; early reads hide the answer', async () => {
  await command({ type: 'countdown', seconds: 1 });
  assert.equal((await service.publicState(eventId)).correctAnswer, null);
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const fresh = await questionGameService(db).publicState(eventId);
  assert.equal(fresh.phase, 'revealed');
  assert.equal(fresh.correctAnswer, 'B');
  await command({ type: 'question', content: { ...content, question: 'Next question' } });
  const next = await service.publicState(eventId);
  assert.equal(next.phase, 'question');
  assert.equal(next.correctAnswer, null);
  assert.equal(next.answers, null);
  assert.equal((await service.state(eventId)).history.length, 3);
});
test('individual choices reveal in order, survive restarts, deduplicate retries and can switch to all choices', async () => {
  const input: QuestionGameCommand = {
    type: 'next-choice',
    version: (await service.state(eventId)).version,
    requestId: randomUUID(),
  };
  await Promise.all([
    service.execute(eventId, actor, input),
    service.execute(eventId, actor, input),
  ]);
  let visible = await questionGameService(db).publicState(eventId);
  assert.equal(visible.phase, 'question');
  assert.deepEqual(visible.choiceReveal, { id: input.requestId, letter: 'A' });
  assert.deepEqual(visible.answers, ['Venus']);
  assert.equal(visible.correctAnswer, null);
  assert.ok(!JSON.stringify(visible).includes('Mars'));
  await assert.rejects(command({ type: 'countdown', seconds: 10 }), /Show the choices/);
  await assert.rejects(command({ type: 'reveal' }), /Show the choices/);
  await assert.rejects(
    service.execute(eventId, actor, { ...input, requestId: randomUUID() }),
    /game changed/,
  );
  for (let count = 2; count <= 4; count++) {
    await command({ type: 'next-choice' });
    visible = await questionGameService(db).publicState(eventId);
    assert.deepEqual(visible.answers, content.answers.slice(0, count));
    assert.equal(visible.phase, count === 4 ? 'choices' : 'question');
    assert.equal(visible.choiceReveal?.letter, 'ABCD'[count - 1]);
    assert.equal(visible.correctAnswer, null);
  }
  await assert.rejects(command({ type: 'next-choice' }), /Choices can only/);
  await service.execute(eventId, actor, input);
  assert.deepEqual((await service.publicState(eventId)).answers, content.answers);
  await command({ type: 'reveal' });
  assert.equal((await service.publicState(eventId)).correctAnswer, 'B');
  await command({ type: 'question', content });
  assert.equal((await service.publicState(eventId)).answers, null);
  await command({ type: 'next-choice' });
  await command({ type: 'choices' });
  assert.deepEqual((await service.publicState(eventId)).answers, content.answers);
  assert.equal((await service.publicState(eventId)).choiceReveal, null);
  await command({ type: 'clear' });
  assert.equal((await service.publicState(eventId)).answers, null);
  await command({ type: 'question', content });
});

test('preset edits during a live question leave the published question and its history unchanged', async () => {
  const before = await service.state(eventId);
  const preset = before.presets.items[0]!;
  const updated = await service.executePreset(eventId, actor, {
    type: 'save',
    id: preset.id,
    content: { ...content, question: 'A future question', correctAnswer: 'D' },
    version: before.presets.version,
    requestId: randomUUID(),
  });
  assert.deepEqual(updated.content, before.content);
  assert.deepEqual(updated.history, before.history);
  assert.equal(updated.version, before.version);
  assert.equal(updated.phase, before.phase);
  const publicState = await service.publicState(eventId);
  assert.equal('presets' in publicState, false);
  assert.equal(JSON.stringify(publicState).includes('A future question'), false);
});

test('CSV preview and import preserve row order and leave the live question private and unchanged', async () => {
  const admin = supertest.agent(app.app);
  const csrf = (await admin.get('/api/auth/csrf')).body.csrfToken;
  const login = await admin
    .post('/api/auth/login')
    .set('X-CSRF-Token', csrf)
    .send({ email: 'admin@example.test', password })
    .expect(200);
  const path = `/api/question-game/${eventId}/presets/import`;
  const before = await service.state(eventId);
  const request = { version: before.presets.version, requestId: randomUUID() };
  const csv =
    '\uFEFFquestion,a,b,c,d,correct_answer\r\n"First, imported question?",One,Two,Three,Four,b\r\nSecond imported question?,Red,Green,Blue,Gold,D\r\n';
  const upload = (url: string, body = csv) =>
    admin
      .post(url)
      .set('X-CSRF-Token', login.body.csrfToken)
      .attach('file', Buffer.from(body), 'questions.csv');

  const preview = await upload(`${path}/preview`).expect(200);
  assert.equal(preview.body.questions[0].correctAnswer, 'B');
  assert.equal((await service.state(eventId)).presets.version, request.version);
  await upload(path, csv.replace(',Gold,D', ',Gold,E')).query(request).expect(400);
  assert.equal((await service.state(eventId)).presets.items.length, before.presets.items.length);
  await upload(path).query(request).expect(200);
  await upload(path).query(request).expect(200);
  await upload(path)
    .query({ ...request, requestId: randomUUID() })
    .expect(409);
  const after = await service.state(eventId);
  assert.equal(after.presets.version, request.version + 1);
  assert.equal(after.presets.items.length, before.presets.items.length + 2);
  assert.deepEqual(
    after.presets.items.slice(-2).map((item) => item.content),
    preview.body.questions,
  );
  assert.deepEqual(after.content, before.content);
  const publicState = await service.publicState(eventId);
  assert.ok(!JSON.stringify(publicState).includes('imported question'));
});

test('public display is read-only and active-event only; admin commands require role and CSRF', async () => {
  const response = await supertest(app.app)
    .get(`/api/public/events/${code}/question-game`)
    .expect(200);
  assert.equal(response.body.correctAnswer, null);
  assert.equal(response.body.content, undefined);
  assert.equal(response.body.history, undefined);
  assert.equal(response.body.presets, undefined);
  await supertest(app.app).post(`/api/question-game/${eventId}/presets`).expect(403);
  await supertest(app.app).get(`/api/question-game/${eventId}`).expect(401);
  await supertest(app.app).post(`/api/public/events/${code}/question-game`).expect(403);
  for (const role of ['staff', 'admin']) {
    const agent = supertest.agent(app.app);
    const csrf = (await agent.get('/api/auth/csrf')).body.csrfToken;
    const login = await agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrf)
      .send({ email: `${role}@example.test`, password })
      .expect(200);
    await agent.get(`/api/question-game/${eventId}`).expect(role === 'admin' ? 200 : 403);
    const presetInput = {
      type: 'save',
      id: randomUUID(),
      content,
      version: (await service.state(eventId)).presets.version,
      requestId: randomUUID(),
    };
    await agent.post(`/api/question-game/${eventId}/presets`).send(presetInput).expect(403);
    await agent
      .post(`/api/question-game/${eventId}/presets`)
      .set('X-CSRF-Token', login.body.csrfToken)
      .send(presetInput)
      .expect(role === 'admin' ? 200 : 403);
    const input = {
      type: 'choices',
      version: (await service.state(eventId)).version,
      requestId: randomUUID(),
    };
    await agent.post(`/api/question-game/${eventId}`).send(input).expect(403);
    await agent
      .post(`/api/question-game/${eventId}`)
      .set('X-CSRF-Token', login.body.csrfToken)
      .send(input)
      .expect(role === 'admin' ? 200 : 403);
  }
  await db('events').where('id', eventId).update({ status: 'archived' });
  await supertest(app.app).get(`/api/public/events/${code}/question-game`).expect(404);
  await assert.rejects(command({ type: 'reveal' }), /Activate/);
});
