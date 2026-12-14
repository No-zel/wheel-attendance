import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import supertest from 'supertest';
import {
  judgingResults,
  judgingSetupSchema,
  judgingBallotSchema,
  judgingRevealResults,
} from '@wheel/shared';
import { readEnv } from '../src/config/env.js';
import { createDb, migrationConfig } from '../src/database/db.js';
import { seedDevelopment } from '../src/database/seeds/development.js';
import { createApplication } from '../src/app.js';
import { judgingService } from '../src/modules/judging/service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test') || url === process.env.DATABASE_URL)
  throw new Error('A dedicated _test PostgreSQL database is required.');
const schema = `wheel_judging_${randomUUID().replaceAll('-', '')}`,
  owner = createDb(url),
  scoped = new URL(url);
scoped.searchParams.set('options', `-csearch_path=${schema}`);
const db = createDb(scoped.toString()),
  password = randomBytes(24).toString('hex'),
  service = judgingService(db);
let app: ReturnType<typeof createApplication>, eventId: string, code: string, actor: string;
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

test('weighted scores preserve exact ties and setup validates weights and duplicate names', () => {
  const tied = [
    { name: 'A', rank: 1, score: 9 },
    { name: 'B', rank: 1, score: 9 },
    { name: 'C', rank: 3, score: 8 },
  ];
  assert.deepEqual(judgingRevealResults(tied, 'hidden'), []);
  assert.deepEqual(judgingRevealResults(tied, 'first'), tied.slice(0, 2));
  assert.deepEqual(judgingRevealResults(tied, 'second'), []);
  assert.deepEqual(judgingRevealResults(tied, 'third'), tied.slice(2));
  assert.equal(judgingBallotSchema.safeParse({ contestant: 0, scores: [1, 10] }).success, true);
  for (const score of [0, 11, 1.5, 100]) {
    assert.equal(judgingBallotSchema.safeParse({ contestant: 0, scores: [score] }).success, false);
  }
  const setup = {
    title: 'Dance',
    contestants: ['A', 'B', 'C'],
    judges: ['Judge'],
    criteria: [
      { name: 'Technique', weight: 60 },
      { name: 'Performance', weight: 40 },
    ],
  };
  assert.equal(judgingSetupSchema.safeParse(setup).success, true);
  assert.equal(
    judgingSetupSchema.safeParse({ ...setup, judges: ['Judge', 'judge'] }).success,
    false,
  );
  assert.equal(
    judgingSetupSchema.safeParse({ ...setup, criteria: [{ name: 'Invalid', weight: 50 }] }).success,
    false,
  );
  assert.deepEqual(
    judgingResults(
      setup,
      [
        { contestant: 0, scores: [9, 8] },
        { contestant: 1, scores: [8, 9.5] },
        { contestant: 2, scores: [7, 7] },
      ],
      1,
    ),
    [
      { name: 'A', score: 8.6, rank: 1 },
      { name: 'B', score: 8.6, rank: 1 },
      { name: 'C', score: 7, rank: 3 },
    ],
  );
});

test('private judging enforces roles, CSRF, immutable deduplicated scorecards, complete close and explicit publishing', async () => {
  const admin = supertest.agent(app.app),
    anonymous = supertest.agent(app.app),
    staff = supertest.agent(app.app);
  const adminCsrf = (await admin.get('/api/auth/csrf')).body.csrfToken;
  const login = await admin
    .post('/api/auth/login')
    .set('X-CSRF-Token', adminCsrf)
    .send({ email: 'admin@example.test', password })
    .expect(200);
  const csrf = login.body.csrfToken;
  assert.equal((await admin.get(`/api/judging/${eventId}`).expect(200)).body, null);
  const staffCsrf = (await staff.get('/api/auth/csrf')).body.csrfToken;
  await staff
    .post('/api/auth/login')
    .set('X-CSRF-Token', staffCsrf)
    .send({ email: 'staff@example.test', password })
    .expect(200);
  await anonymous.get(`/api/judging/${eventId}`).expect(401);
  await staff.get(`/api/judging/${eventId}`).expect(403);
  await staff
    .post(`/api/judging/${eventId}/reveal`)
    .set('X-CSRF-Token', (await staff.get('/api/auth/csrf')).body.csrfToken)
    .send({ mode: 'first', version: 0 })
    .expect(403);
  await admin
    .post(`/api/judging/${eventId}/reveal`)
    .send({ mode: 'first', version: 0 })
    .expect(403);
  const setup = {
    title: 'Dance Finals',
    contestants: ['Team A', 'Team B'],
    judges: ['Judge One', 'Judge Two'],
    criteria: [
      { name: 'Technique', weight: 60 },
      { name: 'Stage presence', weight: 40 },
    ],
  };
  await admin.post(`/api/judging/${eventId}`).send(setup).expect(403);
  await admin.post(`/api/judging/${eventId}`).set('X-CSRF-Token', csrf).send(setup).expect(201);
  await assert.rejects(service.create(eventId, actor, setup), /already has a contest/);
  const state = (await service.state(eventId))!;
  const invite = await service.invite(eventId, state.judges[0]!.id, actor);
  const access = await service.exchange(invite.token);
  const raw = await db('judging_judges').where('id', access.judgeId).first();
  assert.notEqual(raw.credential_hash, invite.token);
  assert.ok(!JSON.stringify(await service.state(eventId)).includes(raw.credential_hash));
  const judge = supertest.agent(app.app),
    judgeCsrf = (await judge.get('/api/auth/csrf')).body.csrfToken;
  await judge
    .post('/api/public/judging/exchange')
    .set('X-CSRF-Token', judgeCsrf)
    .send(invite)
    .expect(200);
  await anonymous.get('/api/public/judging/judge').expect(401);
  await judge
    .post('/api/public/judging/score')
    .set('X-CSRF-Token', judgeCsrf)
    .send({ contestant: 0, scores: [9, 8] })
    .expect(409);
  await service.transition(eventId, actor, 'open');
  await assert.rejects(service.reveal(eventId, actor, { mode: 'all', version: 0 }), /Finalize/);
  await assert.rejects(service.transition(eventId, actor, 'close'), /Every judge/);
  await judge
    .post('/api/public/judging/score')
    .set('X-CSRF-Token', judgeCsrf)
    .send({ contestant: 0, scores: [11, 8] })
    .expect(400);
  await assert.rejects(service.submit(access, { contestant: 0, scores: [9] }), /all criteria/);
  await Promise.all([
    service.submit(access, { contestant: 0, scores: [9, 8] }),
    service.submit(access, { contestant: 0, scores: [9, 8] }),
  ]);
  await assert.rejects(
    service.submit(access, { contestant: 0, scores: [1, 1] }),
    /already been submitted/,
  );
  await service.submit(access, { contestant: 1, scores: [8, 8] });
  await assert.rejects(
    db('judging_ballots').where('event_id', eventId).update({ scores: '[0,0]' }),
    /immutable/,
  );
  const rotated = await service.invite(eventId, access.judgeId, actor);
  await assert.rejects(service.judgeState(access), /no longer available/);
  await judge.get('/api/public/judging/judge').expect(401);
  await assert.rejects(service.exchange(invite.token), /Invalid judge invitation/);
  assert.equal((await service.judgeState(await service.exchange(rotated.token))).ballots.length, 2);
  const second = await service.exchange(
    (await service.invite(eventId, state.judges[1]!.id, actor)).token,
  );
  assert.deepEqual((await service.judgeState(second)).ballots, []);
  // A historical hundred-point ballot stays untouched and reads back on the ten-point scale.
  await db('judging_ballots').insert({
    event_id: eventId,
    judge_id: second.judgeId,
    contestant: 0,
    scores: '[70,100]',
  });
  assert.deepEqual((await service.judgeState(second)).ballots, [
    { contestant: 0, scores: [7, 10] },
  ]);
  await service.submit(second, { contestant: 1, scores: [10, 10] });
  assert.deepEqual(
    (
      await db('judging_ballots')
        .where({ event_id: eventId, judge_id: second.judgeId, contestant: 0 })
        .first()
    ).scores,
    [70, 100],
  );
  await service.transition(eventId, actor, 'close');
  assert.deepEqual((await service.state(eventId))!.results, []);
  assert.equal((await service.state(eventId))!.reveal.mode, 'hidden');
  const hidden = await anonymous.get(`/api/public/judging/display/${code}`).expect(200);
  assert.deepEqual(hidden.body.results, []);
  assert.equal(hidden.body.judges, undefined);
  assert.equal(hidden.body.contestants, undefined);
  await assert.rejects(service.transition(eventId, actor, 'open'), /status changed/);
  await assert.rejects(
    service.reveal(eventId, actor, { mode: 'third', version: 0 }),
    /no contestant/,
  );
  await admin
    .post(`/api/judging/${eventId}/reveal`)
    .set('X-CSRF-Token', csrf)
    .send({ mode: 'second', action: 'reveal', version: 0 })
    .expect(409);
  await admin
    .post(`/api/judging/${eventId}/reveal`)
    .set('X-CSRF-Token', csrf)
    .send({ mode: 'second', action: 'tease', version: 0 })
    .expect(200);
  const teaser = await judgingService(db).publicState(code);
  assert.equal(teaser.reveal.phase, 'teasing');
  assert.equal(teaser.reveal.revealedAt, null);
  assert.deepEqual(teaser.results, []);
  assert.deepEqual((await service.state(eventId))!.results, []);
  await service.reveal(eventId, actor, { mode: 'second', action: 'tease', version: 1 });
  assert.equal((await service.state(eventId))!.reveal.version, 1);
  await assert.rejects(
    service.reveal(eventId, actor, { mode: 'first', version: 1 }),
    /Start the teaser/,
  );
  await admin
    .post(`/api/judging/${eventId}/reveal`)
    .set('X-CSRF-Token', csrf)
    .send({ mode: 'second', action: 'reveal', version: 1 })
    .expect(200);
  const secondPlace = (await anonymous.get(`/api/public/judging/display/${code}`).expect(200)).body;
  assert.deepEqual(secondPlace.results, [{ name: 'Team A', score: 8.4, rank: 2 }]);
  assert.equal(secondPlace.reveal.mode, 'second');
  assert.ok(secondPlace.reveal.revealedAt);
  assert.ok(!JSON.stringify(secondPlace).includes('Team B'));
  assert.equal(secondPlace.availableRanks, undefined);
  assert.deepEqual((await judgingService(db).publicState(code)).results, secondPlace.results);
  await assert.rejects(
    service.reveal(eventId, actor, { mode: 'first', version: 0 }),
    /display changed/,
  );
  await service.reveal(eventId, actor, { mode: 'first', action: 'tease', version: 2 });
  assert.deepEqual((await service.publicState(code)).results, []);
  await service.reveal(eventId, actor, { mode: 'first', version: 3 });
  assert.deepEqual((await service.publicState(code)).results, [
    { name: 'Team B', score: 9, rank: 1 },
  ]);
  await service.reveal(eventId, actor, { mode: 'all', version: 4 });
  const published = await anonymous.get(`/api/public/judging/display/${code}`).expect(200);
  assert.equal(published.body.results[0].name, 'Team B');
  assert.equal(published.body.results.length, 2);
  assert.equal(published.body.reveal.mode, 'all');
  await service.submit(second, { contestant: 1, scores: [10, 10] });
  assert.equal((await db('judging_ballots').count('* as count').first())!.count, '4');
  await db('events').where('id', eventId).update({ status: 'archived' });
  await anonymous.get(`/api/public/judging/display/${code}`).expect(404);
  await assert.rejects(service.judgeState(second), /no longer available/);
  await assert.rejects(
    service.reveal(eventId, actor, { mode: 'first', version: 3 }),
    /active event/,
  );
});
