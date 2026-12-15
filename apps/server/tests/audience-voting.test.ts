import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import supertest from 'supertest';
import type { AudienceCommand } from '@wheel/shared';
import { readEnv } from '../src/config/env.js';
import { createDb, migrationConfig } from '../src/database/db.js';
import { seedDevelopment } from '../src/database/seeds/development.js';
import { createApplication } from '../src/app.js';
import { judgingService } from '../src/modules/judging/service.js';
import { audienceVotingService } from '../src/modules/audience-voting/service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test') || url === process.env.DATABASE_URL)
  throw new Error('A dedicated _test PostgreSQL database is required.');
const schema = `wheel_audience_${randomUUID().replaceAll('-', '')}`,
  owner = createDb(url),
  scoped = new URL(url);
scoped.searchParams.set('options', `-csearch_path=${schema}`);
const db = createDb(scoped.toString()),
  password = randomBytes(24).toString('hex'),
  judging = judgingService(db),
  service = audienceVotingService(db);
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

const people: string[] = [];
const nominations = ['Nominee A', 'Nominee B', 'Nominee C'];
const nomineeIds: string[] = [];
const employeeName = (index: number) => `Audience attendee ${index}`;
let secondNomination: number;
async function command(action: AudienceCommand['action'], nomination = 0) {
  const state = (await judging.state(eventId))!;
  const versions = {
    version: state.audience.version,
    displayVersion: state.reveal.version,
    requestId: randomUUID(),
  };
  return service.command(
    eventId,
    actor,
    action === 'nominate'
      ? { ...versions, action, participantId: nomineeIds[nomination]! }
      : action === 'remove-nominee'
        ? { ...versions, action, nomination }
        : { ...versions, action },
  );
}

test('voting requires a separate nomination list and public reads omit employee identities and preliminary totals', async () => {
  await judging.create(eventId, actor, {
    title: 'Audience Night',
    contestants: ['Team A', 'Team B', 'Team C'],
    judges: ['Judge'],
    criteria: [{ name: 'Performance', weight: 100 }],
  });
  for (let index = 0; index < 5; index++) {
    const [person] = await db('participants')
      .insert({ first_name: employeeName(index), last_name: '' })
      .returning('id');
    people.push(person.id);
    await db('event_participants').insert({ event_id: eventId, participant_id: person.id });
  }
  for (const participantId of people.slice(0, 4)) {
    await db('attendance').insert({
      event_id: eventId,
      participant_id: participantId,
      method: 'staff_assisted',
      recorded_by: actor,
    });
  }
  await assert.rejects(command('open'), /save at least one nomination/i);
  const photo = await sharp({
    create: { width: 32, height: 32, channels: 3, background: 'orange' },
  })
    .png()
    .toBuffer();
  for (const [index, name] of nominations.entries()) {
    const [person] = await db('participants')
      .insert({ first_name: name, last_name: '' })
      .returning('id');
    nomineeIds.push(person.id);
    await db('event_participants').insert({ event_id: eventId, participant_id: person.id });
    if (index === 0) {
      await db('attendance').insert({
        event_id: eventId,
        participant_id: person.id,
        method: 'staff_assisted',
        recorded_by: actor,
        photo_data: photo,
      });
    }
    await command('nominate', index);
  }
  await assert.rejects(command('nominate'), /already on the ballot/);
  await command('remove-nominee', 2);
  await command('nominate', 2);
  await assert.rejects(service.employees(code, 'audience'), /unavailable/);
  await assert.rejects(service.photo(code, 0), /unavailable/);
  await supertest(app.app).get(`/api/attendance/${eventId}/${nomineeIds[0]}/photo`).expect(401);
  assert.deepEqual((await judging.state(eventId))!.audience.nominations, nominations);
  assert.deepEqual(await service.phone(), {
    eventCode: code,
    status: 'draft',
    nominations: [],
    recorded: false,
  });
  await assert.rejects(
    service.vote(code, { employeeName: employeeName(0), nomination: 0, requestId: randomUUID() }),
    /not open/,
  );
});

test('one immutable vote per event participant survives concurrent retries and separate sessions', async () => {
  await command('open');
  await assert.rejects(command('nominate'), /locked/);
  await assert.rejects(command('close'), /at least one/);
  const phone = await service.phone(code);
  const photoUrl = `/api/public/audience-voting/${code}/nominees/0/photo`;
  assert.deepEqual(phone, {
    eventCode: code,
    status: 'open',
    recorded: false,
    nominations: nominations.map((name, index) => ({
      name,
      photoUrl: index === 0 ? photoUrl : null,
    })),
  });
  const visitor = supertest.agent(app.app);
  await visitor
    .get(photoUrl)
    .expect('Content-Type', /image\/png/)
    .expect(200);
  await visitor.get(photoUrl.replace('/0/', '/1/')).expect(404);
  const csrf = (await visitor.get('/api/auth/csrf')).body.csrfToken;
  const suggestions = await visitor
    .post(`/api/public/audience-voting/${code}/employees`)
    .set('X-CSRF-Token', csrf)
    .send({ name: 'Audience attendee' })
    .expect(200);
  assert.deepEqual(
    suggestions.body,
    people.map((_, i) => employeeName(i)),
  );
  assert.deepEqual(await service.employees(code, '%_'), []);
  const vote = {
    employeeName: employeeName(0).toUpperCase().replaceAll(' ', '  '),
    nomination: 0,
    requestId: randomUUID(),
  };
  const checkVoter = () =>
    visitor
      .post(`/api/public/audience-voting/${code}/check-voter`)
      .set('X-CSRF-Token', csrf)
      .send({ employeeName: vote.employeeName });
  await checkVoter().expect(200, { ok: true });
  await Promise.all(Array.from({ length: 8 }, () => service.vote(code, vote)));
  await checkVoter().expect(409, { error: 'A vote is already recorded for this name.' });
  assert.equal((await judging.state(eventId))!.audience.totalVotes, 1);
  await assert.rejects(service.vote(code, { ...vote, nomination: 1 }), /another vote/);
  await assert.rejects(
    service.vote(code, { ...vote, requestId: randomUUID() }),
    /already recorded/,
  );
  await assert.rejects(service.vote('different-event', vote), /unavailable/);
  await assert.rejects(
    service.vote(code, { ...vote, employeeName: 'Unknown employee' }),
    /as registered/,
  );
  await assert.rejects(
    service.vote(code, { employeeName: employeeName(1), nomination: 49, requestId: randomUUID() }),
    /valid nomination/,
  );
  const [sameName] = await db('participants')
    .insert({ first_name: employeeName(3), last_name: '' })
    .returning('id');
  await db('event_participants').insert({ event_id: eventId, participant_id: sameName.id });
  await db('attendance').insert({
    event_id: eventId,
    participant_id: sameName.id,
    method: 'staff_assisted',
    recorded_by: actor,
  });
  const ambiguous = { employeeName: employeeName(3), nomination: 1, requestId: randomUUID() };
  await assert.rejects(service.vote(code, ambiguous), /as registered/);
  await db('attendance')
    .where({ event_id: eventId })
    .whereIn('participant_id', [people[3], sameName.id])
    .update({ status: 'voided' });
  await assert.rejects(service.vote(code, ambiguous), /as registered/);
  await assert.rejects(
    db('judging_audience_votes').where('event_id', eventId).update({ contestant: 1 }),
    /immutable/,
  );
  await assert.rejects(
    db('judging_audience_polls')
      .where('event_id', eventId)
      .update({ nominations: JSON.stringify(['Changed']) }),
    /immutable/,
  );
  const choices = await Promise.allSettled(
    [1, 2].map((nomination) =>
      service.vote(code, { employeeName: employeeName(4), nomination, requestId: randomUUID() }),
    ),
  );
  assert.equal(choices.filter((r) => r.status === 'fulfilled').length, 1);
  secondNomination = choices[0]?.status === 'fulfilled' ? 1 : 2;
  assert.equal((await judging.state(eventId))!.audience.totalVotes, 2);
  const publicState = await judging.publicState(code);
  assert.deepEqual(publicState.audience.winners, []);
  assert.equal('totalVotes' in publicState.audience, false);
  assert.equal(JSON.stringify(publicState).includes('Nominee A'), false);
});

test('closure serializes against arrivals, freezes ties, and reveals only after a versioned host teaser', async () => {
  const before = (await judging.state(eventId))!;
  const close: AudienceCommand = {
    action: 'close',
    version: before.audience.version,
    displayVersion: before.reveal.version,
    requestId: randomUUID(),
  };
  const race = await Promise.allSettled([
    service.command(eventId, actor, close),
    service.vote(code, {
      employeeName: employeeName(2),
      nomination: 3 - secondNomination,
      requestId: randomUUID(),
    }),
  ]);
  assert.equal(race[0]!.status, 'fulfilled');
  const state = (await judging.state(eventId))!;
  assert.equal(state.audience.status, 'closed');
  assert.deepEqual(state.audience.winners, []);
  await service.command(eventId, actor, close);
  await assert.rejects(
    service.command(eventId, actor, { ...close, requestId: randomUUID() }),
    /voting changed/,
  );
  await assert.rejects(
    service.command(eventId, actor, { ...close, action: 'open' }),
    /another action/,
  );
  await assert.rejects(
    service.vote(code, { employeeName: employeeName(2), nomination: 0, requestId: randomUUID() }),
    /not open|already recorded/,
  );
  await assert.rejects(command('tease'), /finalize judging/);
  const judgeId = (await judging.state(eventId))!.judges[0]!.id;
  const invitation = await judging.invite(eventId, judgeId, actor),
    judge = await judging.exchange(invitation.token);
  await judging.transition(eventId, actor, 'open');
  for (let contestant = 0; contestant < 3; contestant++)
    await judging.submit(judge, { contestant, scores: [10 - contestant] });
  await judging.transition(eventId, actor, 'close');
  await assert.rejects(command('reveal'), /Tease Best Dancer/);
  await command('tease');
  const teaser = await judging.publicState(code);
  assert.equal(teaser.audience.display, true);
  assert.equal(teaser.audience.phase, 'teasing');
  assert.deepEqual(teaser.audience.winners, []);
  assert.deepEqual(teaser.results, []);
  await command('reveal');
  const revealed = await judgingService(db).publicState(code);
  assert.equal(revealed.audience.phase, 'revealed');
  assert.ok(revealed.audience.revealedAt);
  const totals = await db('judging_audience_votes')
    .where('event_id', eventId)
    .select('contestant')
    .count('* as count')
    .groupBy('contestant');
  const max = Math.max(...totals.map((t) => Number(t.count)));
  const winners = totals
    .filter((t) => Number(t.count) === max)
    .map((t) => ({ name: nominations[Number(t.contestant)], votes: max }))
    .sort((a, b) => a.name!.localeCompare(b.name!));
  assert.deepEqual(revealed.audience.winners, winners);
  const persisted = await db('judging_audience_polls').where('event_id', eventId).first();
  await assert.rejects(
    db('judging_audience_polls').where('event_id', eventId).update({ results: '[]' }),
    /immutable/,
  );
  await assert.rejects(
    db('judging_audience_polls').where('event_id', eventId).update({ status: 'open' }),
    /immutable/,
  );
  const displayVersion = (await judging.state(eventId))!.reveal.version;
  await judging.reveal(eventId, actor, { mode: 'all', version: displayVersion });
  assert.equal((await judging.publicState(code)).audience.display, false);
  assert.deepEqual((await judging.publicState(code)).audience.winners, []);
  assert.equal((await judging.publicState(code)).results.length, 3);
  const latest = (await judging.state(eventId))!;
  await assert.rejects(
    service.command(eventId, actor, {
      action: 'tease',
      version: latest.audience.version,
      displayVersion,
      requestId: randomUUID(),
    }),
    /display changed/,
  );
  await command('tease');
  await command('reveal');
  assert.deepEqual((await judging.publicState(code)).audience.winners, persisted.results);
});

test('HTTP voting and nominations enforce CSRF, admin roles, event activity and privacy', async () => {
  const anonymous = supertest.agent(app.app);
  await anonymous.get('/api/public/audience-voting').expect(200);
  const closed = await anonymous.get(`/api/public/audience-voting/${code}`).expect(200);
  assert.deepEqual(closed.body, {
    eventCode: code,
    status: 'closed',
    nominations: [],
    recorded: false,
  });
  await anonymous.get(`/api/public/audience-voting/${code}/nominees/0/photo`).expect(404);
  const vote = { employeeName: employeeName(0), nomination: 0, requestId: randomUUID() };
  const route = `/api/public/audience-voting/${code}/vote`;
  await anonymous.post(route).send(vote).expect(403);
  const csrf = (await anonymous.get('/api/auth/csrf')).body.csrfToken;
  await anonymous.post(route).set('X-CSRF-Token', csrf).send(vote).expect(409);
  for (const role of ['staff', 'admin']) {
    const agent = supertest.agent(app.app);
    let csrf = (await agent.get('/api/auth/csrf')).body.csrfToken;
    const login = await agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrf)
      .send({ email: `${role}@example.test`, password })
      .expect(200);
    csrf = login.body.csrfToken;
    await agent
      .post(`/api/audience-voting/${eventId}`)
      .set('X-CSRF-Token', csrf)
      .send({
        action: 'nominate',
        participantId: nomineeIds[0],
        version: 0,
        displayVersion: 0,
        requestId: randomUUID(),
      })
      .expect(role === 'admin' ? 409 : 403);
  }
  await db('events').where('id', eventId).update({ status: 'archived' });
  await anonymous.get(`/api/public/audience-voting/${code}`).expect(404);
  await assert.rejects(command('tease'), /active event/);
});
