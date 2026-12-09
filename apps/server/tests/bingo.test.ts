import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import supertest from 'supertest';
import { bingoPatterns, type BingoCommand, type BingoState } from '@wheel/shared';
import { readEnv } from '../src/config/env.js';
import { createDb, migrationConfig } from '../src/database/db.js';
import { seedDevelopment } from '../src/database/seeds/development.js';
import { createApplication } from '../src/app.js';
import { bingoService } from '../src/modules/bingo/service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test') || url === process.env.DATABASE_URL)
  throw new Error('A dedicated _test PostgreSQL database is required.');
const schema = `wheel_bingo_${randomUUID().replaceAll('-', '')}`,
  owner = createDb(url),
  scoped = new URL(url);
scoped.searchParams.set('options', `-csearch_path=${schema}`);
const db = createDb(scoped.toString()),
  password = randomBytes(24).toString('hex');
const service = bingoService(db);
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
async function command(
  input:
    | Omit<Extract<BingoCommand, { type: 'round' }>, 'version' | 'requestId'>
    | Omit<Extract<BingoCommand, { type: 'call' }>, 'version' | 'requestId'>
    | Omit<Extract<BingoCommand, { type: 'undo' }>, 'version' | 'requestId'>
    | Omit<Extract<BingoCommand, { type: 'winner' }>, 'version' | 'requestId'>,
) {
  return service.execute(eventId, actor, {
    ...input,
    requestId: randomUUID(),
    version: (await service.state(eventId)).version,
  });
}
test('Bingo locks draws, deduplicates retries, exhausts 75 unique calls, and preserves winners across rounds', async () => {
  assert.equal((await service.state(eventId)).round, null);
  await assert.rejects(command({ type: 'call' }), /Start a Bingo round/);
  await command({ type: 'round', pattern: bingoPatterns[0]! });
  const draw: BingoCommand = { type: 'call', version: 1, requestId: randomUUID() };
  const duplicate = await Promise.all([
    service.execute(eventId, actor, draw),
    service.execute(eventId, actor, draw),
  ]);
  assert.equal(duplicate[0]!.calls.length, 1);
  assert.equal(duplicate[1]!.calls.length, 1);
  await assert.rejects(
    service.execute(eventId, actor, { ...draw, type: 'round', pattern: bingoPatterns[1]! }),
    /another action/,
  );
  const parallel = await Promise.allSettled([command({ type: 'call' }), command({ type: 'call' })]);
  assert.equal(parallel.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal((await service.state(eventId)).calls.length, 2);
  for (let i = 2; i < 75; i++) await command({ type: 'call' });
  const full = await service.state(eventId);
  assert.deepEqual(
    full.calls.map((call) => call.number).sort((a, b) => a - b),
    Array.from({ length: 75 }, (_, i) => i + 1),
  );
  await assert.rejects(command({ type: 'call' }), /All 75/);
  await command({ type: 'winner', name: 'Ana Santos', cardLabel: '₱1,000' });
  const award: BingoCommand = {
    type: 'winner',
    name: 'Ben Cruz',
    cardLabel: '₱1,000',
    requestId: randomUUID(),
    version: (await service.state(eventId)).version,
  };
  await service.execute(eventId, actor, award);
  const retried = await service.execute(eventId, actor, award);
  assert.equal(retried.winners.length, 2);
  assert.ok(retried.winners.every((winner) => winner.cardLabel === '₱1,000'));
  await assert.rejects(
    db('bingo_calls').where('round_id', full.round!.id).update({ number: 1 }),
    /immutable/,
  );
  await command({ type: 'round', pattern: bingoPatterns[2]! });
  const fresh = await bingoService(db).state(eventId);
  assert.equal(fresh.round!.number, 2);
  assert.equal(fresh.calls.length, 0);
  assert.deepEqual(fresh.winners.map((winner) => winner.name).sort(), ['Ana Santos', 'Ben Cruz']);
  assert.equal(fresh.winners[0]!.pattern, bingoPatterns[0]!.name);
  assert.equal(fresh.winners[0]!.lastBall, full.calls.at(-1)!.number);
  assert.equal((await db('bingo_calls').count('* as count').first())!.count, '75');
});
test('manual calls persist exact numbers, deduplicate retries, reject duplicates and invalid numbers, and share the random pool', async () => {
  const input: BingoCommand = {
    type: 'call',
    number: 75,
    version: (await service.state(eventId)).version,
    requestId: randomUUID(),
  };
  await Promise.all([
    service.execute(eventId, actor, input),
    service.execute(eventId, actor, input),
  ]);
  const saved = await bingoService(db).state(eventId);
  assert.deepEqual(
    saved.calls.map((call) => call.number),
    [75],
  );
  await assert.rejects(command({ type: 'call', number: 75 }), /already been called/);
  await assert.rejects(service.execute(eventId, actor, { ...input, number: 74 }), /another action/);
  await assert.rejects(
    service.execute(eventId, actor, { ...input, requestId: randomUUID(), number: 74 }),
    /Bingo changed/,
  );
  for (const number of [0, 76, 1.5]) await assert.rejects(command({ type: 'call', number }));
  assert.deepEqual(await service.state(eventId), saved);
  for (let i = 1; i < 75; i++) await command({ type: 'call' });
  const full = await service.state(eventId);
  assert.equal(new Set(full.calls.map((call) => call.number)).size, 75);
  assert.equal(full.calls[0]!.number, 75);
  await command({ type: 'round', pattern: bingoPatterns[0]! });
  assert.deepEqual(
    (await command({ type: 'call', number: 75 })).calls.map((call) => call.number),
    [75],
  );
});

test('undo preserves history, deduplicates concurrent retries, restores the pool and protects winners', async () => {
  await command({ type: 'round', pattern: bingoPatterns[0]! });
  await assert.rejects(command({ type: 'undo' }), /no calls to undo/);
  await command({ type: 'call', number: 12 });
  const before = await command({ type: 'call', number: 75 });
  const undo: BingoCommand = { type: 'undo', requestId: randomUUID(), version: before.version };
  const results = await Promise.all([
    service.execute(eventId, actor, undo),
    service.execute(eventId, actor, undo),
  ]);
  for (const result of results) {
    assert.deepEqual(
      result.calls.map((call) => call.number),
      [12],
    );
    assert.equal(result.version, before.version + 1);
  }
  assert.equal((await db('bingo_calls').where('round_id', before.round!.id)).length, 2);
  assert.deepEqual((await bingoService(db).state(eventId)).calls, results[0]!.calls);
  assert.deepEqual((await service.state(eventId, true)).calls, results[0]!.calls);
  await assert.rejects(
    service.execute(eventId, actor, { ...undo, requestId: randomUUID() }),
    /Bingo changed/,
  );
  await command({ type: 'call', number: 75 });
  // A delayed retry must not reverse the newly called number.
  assert.equal((await service.execute(eventId, actor, undo)).calls.length, 2);
  await command({ type: 'undo' });
  await command({ type: 'undo' });
  await assert.rejects(command({ type: 'undo' }), /no calls to undo/);
  for (let i = 0; i < 76; i++) {
    await command({ type: 'call', number: 75 });
    await command({ type: 'undo' });
  }
  // Fill the pool after corrections: random selection must include the reversed number.
  for (let i = 0; i < 75; i++) await command({ type: 'call' });
  const full = await service.state(eventId);
  assert.equal(new Set(full.calls.map((call) => call.number)).size, 75);
  await command({ type: 'winner', name: 'Undo protected winner', cardLabel: 'Prize' });
  await assert.rejects(command({ type: 'undo' }), /recorded winner/);
  const saved = await service.state(eventId);
  assert.equal(saved.calls.length, 75);
  assert.equal(saved.winners[0]!.lastBall, full.calls.at(-1)!.number);
  await assert.rejects(db('bingo_call_reversals').update({ created_at: new Date() }), /immutable/);
  await command({ type: 'round', pattern: bingoPatterns[1]! });
  await assert.rejects(command({ type: 'undo' }), /no calls to undo/);
});

test('public Bingo is read-only, serialized without private fields, and active-event only; mutations require admin and CSRF', async () => {
  const response = await supertest(app.app).get(`/api/public/events/${code}/bingo`).expect(200);
  const state = response.body as BingoState;
  assert.deepEqual(Object.keys(state).sort(), ['calls', 'round', 'version', 'winners']);
  assert.deepEqual(Object.keys(state.winners[0]!).sort(), [
    'calledAt',
    'cardLabel',
    'id',
    'lastBall',
    'name',
    'pattern',
    'roundNumber',
  ]);
  await supertest(app.app).get(`/api/bingo/${eventId}`).expect(401);
  const agent = supertest.agent(app.app);
  let csrf = (await agent.get('/api/auth/csrf')).body.csrfToken;
  const login = await agent
    .post('/api/auth/login')
    .set('X-CSRF-Token', csrf)
    .send({ email: 'staff@example.test', password })
    .expect(200);
  csrf = login.body.csrfToken;
  await agent.get(`/api/bingo/${eventId}`).expect(403);
  await agent
    .post(`/api/bingo/${eventId}`)
    .set('X-CSRF-Token', csrf)
    .send({ type: 'undo', requestId: randomUUID(), version: state.version })
    .expect(403);
  await agent
    .post(`/api/bingo/${eventId}`)
    .set('X-CSRF-Token', csrf)
    .send({ type: 'call', requestId: randomUUID(), version: state.version })
    .expect(403);
  await agent
    .post(`/api/bingo/${eventId}`)
    .set('X-CSRF-Token', csrf)
    .send({ type: 'call', number: 42, requestId: randomUUID(), version: state.version })
    .expect(403);
  const admin = supertest.agent(app.app);
  csrf = (await admin.get('/api/auth/csrf')).body.csrfToken;
  const loggedIn = await admin
    .post('/api/auth/login')
    .set('X-CSRF-Token', csrf)
    .send({ email: 'admin@example.test', password })
    .expect(200);
  await admin
    .post(`/api/bingo/${eventId}`)
    .send({ type: 'undo', requestId: randomUUID(), version: state.version })
    .expect(403);
  await admin
    .post(`/api/bingo/${eventId}`)
    .send({ type: 'call', requestId: randomUUID(), version: state.version })
    .expect(403);
  await admin
    .post(`/api/bingo/${eventId}`)
    .set('X-CSRF-Token', loggedIn.body.csrfToken)
    .send({
      type: 'round',
      requestId: randomUUID(),
      version: state.version,
      pattern: { name: 'Invalid', cells: [12] },
    })
    .expect(400);
  await db('events').where('id', eventId).update({ status: 'archived' });
  await supertest(app.app).get(`/api/public/events/${code}/bingo`).expect(404);
  await assert.rejects(command({ type: 'call' }), /Activate/);
  await assert.rejects(command({ type: 'undo' }), /Activate/);
  await assert.rejects(command({ type: 'round', pattern: bingoPatterns[0]! }), /Activate/);
});
