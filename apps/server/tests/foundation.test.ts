import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import supertest from 'supertest';
import { io as connect, type Socket } from 'socket.io-client';
import { readEnv } from '../src/config/env.js';
import { createDb, migrationConfig } from '../src/database/db.js';
import { seedDevelopment } from '../src/database/seeds/development.js';
import { createApplication } from '../src/app.js';
import { hashPassword, verifyPassword } from '../src/utils/password.js';
import { getOverview } from '../src/modules/events/service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test'))
  throw new Error(
    'Set TEST_DATABASE_URL to a dedicated PostgreSQL database ending _test. No tests ran.',
  );
if (url === process.env.DATABASE_URL)
  throw new Error('Test and application database URLs must differ.');
const schema = `wheel_test_${randomUUID().replaceAll('-', '')}`;
const adminDb = createDb(url);
const scopedUrl = new URL(url);
scopedUrl.searchParams.set('options', `-csearch_path=${schema}`);
const db = createDb(scopedUrl.toString());
const password = randomBytes(24).toString('hex');
const env = readEnv({
  ...process.env,
  NODE_ENV: 'test',
  DATABASE_URL: scopedUrl.toString(),
  SESSION_SECRET: randomBytes(48).toString('hex'),
});
let app: ReturnType<typeof createApplication>;
let baseUrl: string;
let eventId: string;
let staffId: string;
const sockets: Socket[] = [];
function sessionCookie(response: supertest.Response): string {
  const header = response.headers['set-cookie'];
  const value = Array.isArray(header) ? header[0] : header;
  assert.ok(value, 'Expected a session cookie');
  return value;
}

async function login(email = 'admin@example.test') {
  const agent = supertest.agent(app.app);
  const csrf = await agent.get('/api/auth/csrf').expect(200);
  const response = await agent
    .post('/api/auth/login')
    .set('X-CSRF-Token', csrf.body.csrfToken)
    .send({ email, password })
    .expect(200);
  return { agent, response, csrfToken: response.body.csrfToken as string };
}
async function socket(cookie?: string) {
  const client = connect(baseUrl, {
    autoConnect: false,
    forceNew: true,
    reconnection: false,
    extraHeaders: cookie ? { Cookie: cookie } : {},
  });
  sockets.push(client);
  await new Promise<void>((resolve, reject) => {
    client.once('connect', resolve);
    client.once('connect_error', reject);
    client.connect();
  });
  return client;
}
async function subscribe(client: Socket, audience: 'staff' | 'public' = 'public') {
  return (await client
    .timeout(3000)
    .emitWithAck('event:subscribe', { code: 'christmas-2026', audience })) as {
    ok?: boolean;
    error?: string;
  };
}

before(async () => {
  await adminDb.raw(`CREATE SCHEMA ${schema}`);
  await db.migrate.latest(migrationConfig);
  await db.migrate.rollback(migrationConfig);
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
    500,
  );
  eventId = (await db('events').first()).id;
  staffId = (await db('users').where('role', 'registration_staff').first()).id;
  app = createApplication(env, db);
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
after(async () => {
  sockets.forEach((s) => s.disconnect());
  if (app) await app.close();
  await db.destroy();
  await adminDb.raw(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await adminDb.destroy();
});

test('migrations round-trip; overview reads 500 real PostgreSQL participant records', async () => {
  const { agent } = await login();
  const result = await agent.get('/api/admin/overview').expect(200);
  assert.deepEqual(result.body.stats, {
    participants: 500,
    present: 360,
    absent: 140,
    eligible: 360,
    prizes: 16,
    claimed: 0,
  });
  assert.equal(
    result.body.departments.reduce((sum: number, d: { total: number }) => sum + d.total, 0),
    500,
  );
  assert.equal(result.body.recentAttendance.length, 6);
});
test('scrypt uses random salts and rejects invalid passwords', async () => {
  const first = await hashPassword(password);
  const second = await hashPassword(password);
  assert.notEqual(first, second);
  assert.equal(await verifyPassword(password, first), true);
  assert.equal(await verifyPassword('wrong', first), false);
});
test('anonymous callers cannot access private directories or overview', async () => {
  await supertest(app.app).get('/api/admin/overview').expect(401);
  await supertest(app.app).get(`/api/participants?eventId=${eventId}`).expect(401);
});
test('login is validated, CSRF protected, session rotated, HTTP-only, and persistent', async () => {
  const agent = supertest.agent(app.app);
  const initial = await agent.get('/api/auth/csrf').expect(200);
  await agent.post('/api/auth/login').send({ email: 'admin@example.test', password }).expect(403);
  await agent
    .post('/api/auth/login')
    .set('X-CSRF-Token', initial.body.csrfToken)
    .set('Origin', 'http://evil.test')
    .send({ email: 'admin@example.test', password })
    .expect(403);
  await agent
    .post('/api/auth/login')
    .set('X-CSRF-Token', initial.body.csrfToken)
    .send({ email: 'invalid', password })
    .expect(400);
  const result = await agent
    .post('/api/auth/login')
    .set('X-CSRF-Token', initial.body.csrfToken)
    .send({ email: 'admin@example.test', password })
    .expect(200);
  assert.notEqual(sessionCookie(result).split(';')[0], sessionCookie(initial).split(';')[0]);
  assert.match(sessionCookie(result), /HttpOnly/);
  assert.match(sessionCookie(result), /SameSite=Lax/);
  assert.equal(result.body.user.password_hash, undefined);
  const freshClient = supertest(app.app);
  await freshClient.get('/api/auth/me').set('Cookie', sessionCookie(result)).expect(200);
  assert.ok(await db('sessions').whereRaw("sess->>'userId' = ?", [result.body.user.id]).first());
});
test('staff is authorized for directory browsing and forbidden from administration', async () => {
  const { agent } = await login('staff@example.test');
  await agent.get('/api/admin/overview').expect(403);
  const result = await agent.get(`/api/participants?eventId=${eventId}`).expect(200);
  assert.equal(result.body.items.length, 25);
  assert.equal(result.body.total, 500);
  assert.equal(result.body.items[0].credential_hash, undefined);
});
test('invalid passwords and deactivated accounts fail closed', async () => {
  const agent = supertest.agent(app.app);
  const csrf = (await agent.get('/api/auth/csrf')).body.csrfToken;
  await agent
    .post('/api/auth/login')
    .set('X-CSRF-Token', csrf)
    .send({ email: 'admin@example.test', password: 'incorrect' })
    .expect(401);
  await db('users').where('id', staffId).update({ active: false });
  await agent
    .post('/api/auth/login')
    .set('X-CSRF-Token', csrf)
    .send({ email: 'staff@example.test', password })
    .expect(401);
  await db('users').where('id', staffId).update({ active: true });
});
test('public event response is restricted and draft events stay private', async () => {
  const result = await supertest(app.app).get('/api/public/events/christmas-2026').expect(200);
  assert.equal(result.body.event.id, undefined);
  assert.equal(result.body.participants, undefined);
  assert.equal(result.body.event.selfServiceEnabled, false);
  await db('events').insert({
    code: 'draft-test',
    name: 'Private event',
    starts_at: new Date(),
    status: 'draft',
  });
  await supertest(app.app).get('/api/public/events/draft-test').expect(404);
});
test('directory pagination, validation and literal search work', async () => {
  const { agent } = await login();
  const first = await agent.get(`/api/participants?eventId=${eventId}`).expect(200);
  const second = await agent.get(`/api/participants?eventId=${eventId}&page=2`).expect(200);
  assert.notEqual(first.body.items[0].id, second.body.items[0].id);
  await agent.get('/api/participants?eventId=invalid').expect(400);
  const literal = await agent.get(`/api/participants?eventId=${eventId}&search=%25`).expect(200);
  assert.equal(literal.body.total, 0);
});
test('database prevents duplicate and simultaneous attendance inserts', async () => {
  const absent = await db('event_participants as ep')
    .where('ep.event_id', eventId)
    .whereNotExists(
      db('attendance as a')
        .select('id')
        .whereRaw('a.event_id = ep.event_id AND a.participant_id = ep.participant_id'),
    )
    .first();
  const record = {
    event_id: eventId,
    participant_id: absent.participant_id,
    method: 'staff_assisted',
    recorded_by: staffId,
  };
  const results = await Promise.allSettled([
    db('attendance').insert(record),
    db('attendance').insert(record),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const failed = results.find((r) => r.status === 'rejected');
  assert.equal(failed?.reason.code, '23505');
  await db('attendance').where(record).delete();
});
test('database rejects cross-event attendance and negative prize quantities', async () => {
  const participant = await db('participants').first();
  const otherEvent = await db('events').where('code', 'draft-test').first();
  await assert.rejects(
    db('attendance').insert({
      event_id: otherEvent.id,
      participant_id: participant.id,
      method: 'self_service',
    }),
    { code: '23503' },
  );
  await assert.rejects(db('prizes').insert({ event_id: eventId, name: 'Invalid', quantity: -1 }), {
    code: '23514',
  });
});
test('eligibility tracks present-only, active status and department rules', async () => {
  const event = await db('events').where('id', eventId).first();
  const department = await db('departments').first();
  await db('events')
    .where('id', eventId)
    .update({ present_only: false, eligible_department_id: department.id });
  const expected = await db('participants')
    .where({ status: 'active', department_id: department.id })
    .count('* as count')
    .first();
  assert.equal((await getOverview(db)).stats.eligible, Number(expected!.count));
  await db('events')
    .where('id', eventId)
    .update({ present_only: event.present_only, eligible_department_id: null });
});
test('socket subscriptions authorize private rooms and public state recovers on reconnect', async () => {
  const client = await socket();
  assert.equal((await subscribe(client, 'staff')).ok, undefined);
  const state = new Promise<{ phase: string; event: { code: string; participants?: unknown } }>(
    (resolve) => client.once('display:state', resolve),
  );
  assert.equal((await subscribe(client)).ok, true);
  const current = await state;
  assert.equal(current.phase, 'waiting');
  assert.equal(current.event.participants, undefined);
  client.disconnect();
  await new Promise<void>((resolve) => {
    client.once('connect', resolve);
    client.connect();
  });
  const recovered = new Promise<unknown>((resolve) => client.once('display:state', resolve));
  await subscribe(client);
  assert.deepEqual(await recovered, current);
});
test('logout revokes persisted session and disconnects authenticated sockets', async () => {
  const { agent, response, csrfToken } = await login();
  const client = await socket(sessionCookie(response));
  assert.equal((await subscribe(client, 'staff')).ok, true);
  const disconnected = new Promise<void>((resolve) => {
    client.once('disconnect', () => resolve());
  });
  await agent.post('/api/auth/logout').set('X-CSRF-Token', csrfToken).expect(204);
  await disconnected;
  await agent.get('/api/auth/me').expect(401);
  await supertest(app.app).get('/api/auth/me').set('Cookie', sessionCookie(response)).expect(401);
});
test('seed refuses production and populated databases without replacing records', async () => {
  await assert.rejects(seedDevelopment(db, { NODE_ENV: 'production' }), /development\/test only/);
  await assert.rejects(
    seedDevelopment(db, {
      NODE_ENV: 'test',
      SEED_ADMIN_EMAIL: 'admin@example.test',
      SEED_ADMIN_PASSWORD: password,
      SEED_STAFF_EMAIL: 'staff@example.test',
      SEED_STAFF_PASSWORD: password,
    }),
    /empty database/,
  );
  assert.equal(Number((await db('participants').count('* as count').first())!.count), 500);
});

test('database enforces one live draw and one winner per draw; overview excludes recorded winners', async () => {
  const admin = await db('users').where('role', 'admin').first();
  const prize = await db('prizes').where('event_id', eventId).first();
  const participant = await db('attendance')
    .where({ event_id: eventId, status: 'present' })
    .first();
  const ids = [randomUUID(), randomUUID()];
  const results = await Promise.allSettled(
    ids.map((id) =>
      db('raffle_draws').insert({
        id,
        event_id: eventId,
        prize_id: prize.id,
        initiated_by: admin.id,
        status: 'spinning',
        starts_at: new Date(Date.now() - 10000),
        reveal_at: new Date(Date.now() - 1000),
      }),
    ),
  );
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.find((r) => r.status === 'rejected')?.reason.code, '23505');
  const draw = await db('raffle_draws').whereIn('id', ids).first();
  try {
    await db('raffle_draw_entries').insert({
      draw_id: draw.id,
      event_id: eventId,
      participant_id: participant.participant_id,
      ordinal: 0,
      display_name: 'Historical snapshot',
    });
    const record = {
      event_id: eventId,
      draw_id: draw.id,
      participant_id: participant.participant_id,
    };
    await db('raffle_winners').insert(record);
    await assert.rejects(db('raffle_winners').insert(record), { code: '23505' });
    assert.equal((await getOverview(db)).stats.eligible, 359);
    await db('events').where('id', eventId).update({ exclude_previous_winners: false });
    assert.equal((await getOverview(db)).stats.eligible, 360);
  } finally {
    await db('events').where('id', eventId).update({ exclude_previous_winners: true });
    await db('raffle_draws')
      .where({ id: draw.id, status: 'spinning' })
      .update({ status: 'revealed' });
    await db('raffle_draws')
      .where('id', draw.id)
      .update({ status: 'redrawn', redraw_reason: 'Constraint test completed' });
    await db('raffle_winners').where('draw_id', draw.id).update({ status: 'redrawn' });
  }
});

test('empty eligibility pools return zero without a fabricated winner', async () => {
  await db('participants').update({ status: 'inactive' });
  try {
    const overview = await getOverview(db);
    assert.equal(overview.stats.eligible, 0);
    assert.deepEqual(overview.recentWinners, []);
  } finally {
    await db('participants').update({ status: 'active' });
  }
});

test('login rate limiting is enforced', async () => {
  // Previous tests already used this IP; the limiter must eventually reject more attempts.
  const agent = supertest.agent(app.app);
  const csrf = (await agent.get('/api/auth/csrf')).body.csrfToken;
  let limited = false;
  for (let i = 0; i < 12; i++) {
    const response = await agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrf)
      .send({ email: 'nobody@example.test', password: 'wrong' });
    if (response.status === 429) {
      limited = true;
      break;
    }
  }
  assert.equal(limited, true);
});
