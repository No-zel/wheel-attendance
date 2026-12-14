import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { AddressInfo } from 'node:net';
import supertest from 'supertest';
import sharp from 'sharp';
import { io as connect, type Socket } from 'socket.io-client';
import { readEnv } from '../src/config/env.js';
import { createDb, migrationConfig } from '../src/database/db.js';
import { seedDevelopment } from '../src/database/seeds/development.js';
import { createApplication } from '../src/app.js';
import { hashPassword } from '../src/utils/password.js';
import type { RaffleDraw, EventSummary } from '@wheel/shared';
import { parsePickerNames, type NamePickerAdminState, type NamePickerState } from '@wheel/shared';
import { namePickerService } from '../src/modules/name-picker/service.js';
import { raffleService } from '../src/modules/raffle/service.js';
const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test') || url === process.env.DATABASE_URL)
  throw new Error('A dedicated _test PostgreSQL database is required.');
const schema = `wheel_raffle_${randomUUID().replaceAll('-', '')}`,
  owner = createDb(url),
  scoped = new URL(url);
scoped.searchParams.set('options', `-csearch_path=${schema}`);
const db = createDb(scoped.toString()),
  password = randomBytes(24).toString('hex'),
  env = readEnv({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: scoped.toString(),
    SESSION_SECRET: randomBytes(48).toString('hex'),
  });
let app: ReturnType<typeof createApplication>,
  baseUrl: string,
  eventId: string,
  prizeId: string,
  firstDraw: RaffleDraw,
  firstWinner: string;
type Auth = { agent: ReturnType<typeof supertest.agent>; csrf: string; cookie: string };
let admin: Auth, staff: Auth, operator: Auth;
const sockets: Socket[] = [];
async function start() {
  app = createApplication(env, db);
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
}
async function login(email = 'admin@example.test'): Promise<Auth> {
  const agent = supertest.agent(app.app),
    csrf = (await agent.get('/api/auth/csrf').expect(200)).body.csrfToken,
    response = await agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrf)
      .send({ email, password })
      .expect(200);
  const cookies = response.headers['set-cookie'];
  const cookie = Array.isArray(cookies) ? cookies[0]! : cookies!;
  return { agent, csrf: response.body.csrfToken, cookie };
}
function post(path: string, body: object = {}, actor = admin) {
  return actor.agent.post(`/api${path}`).set('X-CSRF-Token', actor.csrf).send(body);
}
function put(path: string, body: object, actor = admin) {
  return actor.agent.put(`/api${path}`).set('X-CSRF-Token', actor.csrf).send(body);
}
async function eventSettings(values: Partial<EventSummary>) {
  const current = (await admin.agent.get('/api/events').expect(200)).body.items.find(
    (e: EventSummary) => e.id === eventId,
  );
  await put(`/events/${eventId}`, { ...current, ...values }).expect(200);
}
async function newPrize(name: string, quantity = 1, allowPreviousWinners = false) {
  return (
    await post('/prizes', {
      eventId,
      name,
      category: 'Minor Prize',
      quantity,
      drawOrder: 1,
      allowPreviousWinners,
    }).expect(201)
  ).body.prize.id as string;
}
async function draw(prize = prizeId, requestId = randomUUID()) {
  return (await post(`/raffle/${eventId}/draw`, { prizeId: prize, requestId }).expect(201)).body
    .draw as RaffleDraw;
}
async function revealed(id: string) {
  const expires = Date.now() + 8000;
  while (Date.now() < expires) {
    const state = (await admin.agent.get(`/api/raffle/${eventId}/state`).expect(200)).body;
    if (state.draw?.id === id && state.draw.status !== 'spinning') return state.draw as RaffleDraw;
    await delay(100);
  }
  throw new Error('Server did not reveal the saved draw within deadline');
}
async function confirm(id: string) {
  return (await post(`/raffle/${eventId}/draws/${id}/confirm`).expect(200)).body;
}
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
    500,
  );
  await db('users').insert({
    email: 'operator@example.test',
    name: 'Raffle Operator',
    role: 'raffle_operator',
    password_hash: await hashPassword(password),
  });
  eventId = (await db('events').first()).id;
  await start();
  admin = await login();
  staff = await login('staff@example.test');
  operator = await login('operator@example.test');
  await eventSettings({ registrationOpen: true, selfServiceEnabled: true });
});
after(async () => {
  sockets.forEach((s) => s.disconnect());
  if (app) await app.close();
  await db.destroy();
  await owner.raw(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await owner.destroy();
});

test('roles protect prize mutations, snapshots and raffle operations', async () => {
  await supertest(app.app).get(`/api/raffle/${eventId}/state`).expect(401);
  await staff.agent.get(`/api/raffle/${eventId}/state`).expect(403);
  await post(
    '/prizes',
    { eventId, name: 'Forbidden', category: 'Minor Prize', quantity: 1 },
    operator,
  ).expect(403);
  await operator.agent.get(`/api/prizes?eventId=${eventId}`).expect(200);
  await post(
    `/raffle/${eventId}/draw`,
    { prizeId: randomUUID(), requestId: randomUUID() },
    staff,
  ).expect(403);
});
test('prizes are versioned, image-validated and event scoped', async () => {
  prizeId = await newPrize('Test grand prize', 2);
  const prize = (
    await admin.agent.get(`/api/prizes?eventId=${eventId}`).expect(200)
  ).body.items.find((p: { id: string }) => p.id === prizeId);
  await put(`/prizes/${prizeId}`, { ...prize, description: 'Original prize description' }).expect(
    200,
  );
  await put(`/prizes/${prizeId}`, { ...prize, name: 'Stale edit' }).expect(409);
  const png = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#c9a45c' } })
    .png()
    .toBuffer();
  await admin.agent
    .post(`/api/prizes/${prizeId}/image?eventId=${eventId}`)
    .set('X-CSRF-Token', admin.csrf)
    .attach('file', png, 'prize.png')
    .expect(204);
  await admin.agent
    .post(`/api/prizes/${prizeId}/image?eventId=${eventId}`)
    .set('X-CSRF-Token', admin.csrf)
    .attach('file', Buffer.from('<svg/>'), 'fake.png')
    .expect(400);
  await post(`/raffle/${eventId}/draw`, { prizeId: randomUUID(), requestId: randomUUID() }).expect(
    409,
  );
});
test('eligibility handles present-only, all registered, inactive and department restrictions', async () => {
  const path = `/api/raffle/${eventId}/pool?prizeId=${prizeId}`;
  assert.equal((await admin.agent.get(path).expect(200)).body.items.length, 360);
  await eventSettings({ presentOnly: false });
  assert.equal((await admin.agent.get(path).expect(200)).body.items.length, 500);
  const department = await db('departments').first();
  await eventSettings({ eligibleDepartmentId: department.id });
  const count = Number(
    (await db('participants').where('department_id', department.id).count('* as count').first())!
      .count,
  );
  assert.equal((await admin.agent.get(path).expect(200)).body.items.length, count);
  await eventSettings({ eligibleDepartmentId: null });
});
test('public waiting preview exposes wheel names, eligible count and prize branding only', async () => {
  const response = await supertest(app.app)
    .get('/api/public/events/christmas-2026/raffle')
    .expect(200);
  assert.equal(response.body.draw, null);
  assert.equal(response.body.waiting.eligibleCount, 500);
  assert.equal(response.body.waiting.wheelNames.length, 500);
  assert.ok(response.body.waiting.wheelNames.every((name: unknown) => typeof name === 'string'));
  assert.equal(typeof response.body.waiting.prize.name, 'string');
  assert.equal(response.body.waiting.items, undefined);
  assert.equal(response.body.waiting.participants, undefined);
  assert.equal(response.body.waiting.prize.employeeId, undefined);
  await supertest(app.app)
    .get(`/api/public/events/christmas-2026/prizes/${prizeId}/image`)
    .expect('Content-Type', /image\/png/)
    .expect(200);
  await supertest(app.app)
    .get(`/api/public/events/private-event/prizes/${prizeId}/image`)
    .expect(404);
  await supertest(app.app)
    .get(`/api/public/events/christmas-2026/prizes/${randomUUID()}/image`)
    .expect(404);
});

test('prize previews are authorized, event-scoped and shared between operator state and the public projector', async () => {
  const path = `/raffle/${eventId}/selection`,
    otherPrize = await newPrize('Selected preview prize', 2);
  await staff.agent
    .post(`/api${path}`)
    .set('X-CSRF-Token', staff.csrf)
    .send({ prizeId: otherPrize })
    .expect(403);
  await supertest(app.app).post(`/api${path}`).send({ prizeId: otherPrize }).expect(403);
  const selected = (await post(path, { prizeId: otherPrize }, operator).expect(200)).body;
  assert.equal(selected.selectedPrizeId, otherPrize);
  assert.equal(selected.draw, null);
  assert.equal(selected.waiting.prize.name, 'Selected preview prize');
  const publicView = (
    await supertest(app.app).get('/api/public/events/christmas-2026/raffle').expect(200)
  ).body;
  assert.equal(publicView.selectedPrizeId, otherPrize);
  assert.equal(publicView.waiting.prize.name, selected.waiting.prize.name);
  assert.equal((await db('events').where('id', eventId).first()).preview_prize_id, otherPrize);
  const [otherEvent] = await db('events')
      .insert({ code: 'preview-other', name: 'Other event', starts_at: '2020-01-01T00:00:00Z' })
      .returning('id'),
    [foreignPrize] = await db('prizes')
      .insert({ event_id: otherEvent.id, name: 'Foreign prize', quantity: 1 })
      .returning('id');
  await post(path, { prizeId: foreignPrize.id }).expect(409);
  const inactive = await newPrize('Inactive preview prize');
  await db('prizes').where('id', inactive).update({ status: 'inactive' });
  await post(path, { prizeId: inactive }).expect(409);
  await post(path, { prizeId }).expect(200);
});

test('12 concurrent draw requests select one winner, freeze 500 entries and reserve one unit', async () => {
  const results = await Promise.all(
    Array.from({ length: 12 }, () =>
      post(`/raffle/${eventId}/draw`, { prizeId, requestId: randomUUID() }, operator),
    ),
  );
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  assert.equal(results.filter((r) => r.status === 409).length, 11);
  firstDraw = results.find((r) => r.status === 201)!.body.draw;
  assert.equal(firstDraw.winner, null);
  await post(`/raffle/${eventId}/selection`, { prizeId }).expect(409);
  assert.equal(Date.parse(firstDraw.revealAt) - Date.parse(firstDraw.startsAt), 2500);
  assert.equal(firstDraw.poolSize, 500);
  assert.equal(firstDraw.segments, 60);
  const entries = await db('raffle_draw_entries').where('draw_id', firstDraw.id);
  assert.equal(entries.length, 500);
  assert.deepEqual(
    firstDraw.wheelNames,
    entries.sort((a, b) => a.ordinal - b.ordinal).map((entry) => entry.display_name),
  );
  const winner = await db('raffle_winners').where('draw_id', firstDraw.id).first();
  firstWinner = winner.participant_id;
  assert.ok(entries.some((e) => e.participant_id === firstWinner));
  assert.equal((await db('prizes').where('id', prizeId).first()).awarded_quantity, 1);
});
test('all HTTP and reconnect state withhold winner identity and snapshot before reveal', async () => {
  const frozen = (
    await operator.agent.get(`/api/raffle/${eventId}/pool?prizeId=${prizeId}`).expect(200)
  ).body.items;
  assert.equal(frozen.length, 500);
  assert.ok(frozen.some((p: { participantId: string }) => p.participantId === firstWinner));
  const otherPrize = await db('prizes').whereNot('id', prizeId).first();
  await operator.agent.get(`/api/raffle/${eventId}/pool?prizeId=${otherPrize.id}`).expect(409);
  const publicState = await supertest(app.app)
    .get('/api/public/events/christmas-2026/raffle')
    .expect(200);
  assert.equal(publicState.body.draw.winner, null);
  assert.equal(publicState.body.draw.entries, undefined);
  assert.equal(publicState.body.draw.selectedParticipantId, undefined);
  assert.deepEqual(publicState.body.draw.wheelNames, firstDraw.wheelNames);
  assert.equal(publicState.body.draw.winnerSegment, undefined);
  assert.ok(!JSON.stringify(publicState.body).includes(firstWinner));
  const history = await operator.agent.get(`/api/raffle/${eventId}/history`).expect(200);
  assert.equal(history.body.items[0].winner, null);
  await admin.agent.get(`/api/raffle/${eventId}/draws/${firstDraw.id}/snapshot`).expect(409);
  await post(`/raffle/${eventId}/draws/${firstDraw.id}/confirm`).expect(409);
  const socket = connect(baseUrl, { autoConnect: false, forceNew: true, reconnection: false });
  sockets.push(socket);
  await new Promise<void>((resolve) => {
    socket.once('connect', resolve);
    socket.connect();
  });
  const state = new Promise<{ raffle: { draw: RaffleDraw } }>((resolve) =>
    socket.once('display:state', resolve),
  );
  assert.equal(
    (
      await socket
        .timeout(3000)
        .emitWithAck('event:subscribe', { code: 'christmas-2026', audience: 'public' })
    ).ok,
    true,
  );
  assert.equal((await state).raffle.draw.winner, null);
});
test('database rejects snapshot mutation, winner replacement, early reveal and historical deletes', async () => {
  await assert.rejects(
    db('raffle_draw_entries').where('draw_id', firstDraw.id).update({ display_name: 'Tampered' }),
    { code: '23514' },
  );
  await assert.rejects(db('raffle_draw_entries').where('draw_id', firstDraw.id).delete(), {
    code: '23514',
  });
  await assert.rejects(db('raffle_winners').where('draw_id', firstDraw.id).delete(), {
    code: '23514',
  });
  await assert.rejects(db('raffle_draws').where('id', firstDraw.id).delete(), { code: '23514' });
  await assert.rejects(
    db('raffle_draws').where('id', firstDraw.id).update({ reveal_at: new Date() }),
    { code: '23514' },
  );
  await assert.rejects(
    db('raffle_draws').where('id', firstDraw.id).update({ status: 'revealed' }),
    { code: '23514' },
  );
  const other = await db('participants').whereNot('id', firstWinner).first();
  await assert.rejects(
    db('raffle_winners').where('draw_id', firstDraw.id).update({ participant_id: other.id }),
    { code: '23514' },
  );
});
test('new attendance and members are accepted while the draw snapshot stays frozen', async () => {
  const absent = await db('event_participants as ep')
      .where('ep.event_id', eventId)
      .whereNotExists(
        db('attendance as a')
          .select('a.id')
          .whereRaw('a.event_id=ep.event_id AND a.participant_id=ep.participant_id'),
      )
      .first(),
    station = await db('stations').first();
  await post(
    `/attendance/${eventId}/check-in`,
    { participantId: absent.participant_id, stationId: station.id },
    staff,
  ).expect(200);
  const joined = await post('/participants', {
    eventId,
    firstName: 'New',
    lastName: 'Guest',
  }).expect(201);
  assert.equal((await db('raffle_draw_entries').where('draw_id', firstDraw.id)).length, 500);
  assert.equal(
    await db('raffle_draw_entries')
      .where({ draw_id: firstDraw.id, participant_id: joined.body.id })
      .first(),
    undefined,
  );
  const preview = (await operator.agent.get(`/api/raffle/${eventId}/pool?prizeId=${prizeId}`)).body
    .items;
  assert.equal(preview.length, 500);
  assert.ok(
    !preview.some((entry: { participantId: string }) => entry.participantId === joined.body.id),
  );
  const display = (await supertest(app.app).get('/api/public/events/christmas-2026/raffle')).body
    .draw;
  assert.equal(display.poolSize, 500);
  assert.deepEqual(display.wheelNames, firstDraw.wheelNames);
  const current = (await admin.agent.get('/api/events')).body.items[0];
  await put(`/events/${eventId}`, current).expect(409);
  const prize = (await admin.agent.get(`/api/prizes?eventId=${eventId}`)).body.items.find(
    (p: { id: string }) => p.id === prizeId,
  );
  await put(`/prizes/${prizeId}`, prize).expect(409);
});
test('restart preserves winner and future deadline; overdue reconciliation reveals original selection', async () => {
  const before = await db('raffle_draws').where('id', firstDraw.id).first(),
    cookie = admin.cookie;
  await app.close();
  await delay(Math.max(0, before.reveal_at.getTime() - Date.now()) + 75);
  await start();
  await supertest(app.app).get('/api/auth/me').set('Cookie', cookie).expect(200);
  admin = await login();
  operator = await login('operator@example.test');
  staff = await login('staff@example.test');
  const result = await revealed(firstDraw.id);
  assert.ok(result.winner);
  const snapshot = (
    await admin.agent.get(`/api/raffle/${eventId}/draws/${firstDraw.id}/snapshot`).expect(200)
  ).body;
  assert.equal(snapshot.selectedParticipantId, firstWinner);
  assert.equal(snapshot.draw.wheelNames[snapshot.draw.winner.segment], snapshot.draw.winner.name);
  assert.equal(
    (await db('raffle_draws').where('id', firstDraw.id).first()).reveal_at.toISOString(),
    before.reveal_at.toISOString(),
  );
  assert.equal(snapshot.entries.length, 500);
  assert.equal(result.winner && 'participantId' in result.winner, false);
});
test('confirmation is idempotent, previous winners are excluded unless prize permits them', async () => {
  await confirm(firstDraw.id);
  await confirm(firstDraw.id);
  const entries = (await admin.agent.get(`/api/raffle/${eventId}/pool?prizeId=${prizeId}`)).body
    .items;
  assert.equal(entries.length, 500);
  assert.ok(!entries.some((p: { participantId: string }) => p.participantId === firstWinner));
  const special = await newPrize('Repeat-friendly category', 1, true);
  const repeat = (await operator.agent.get(`/api/raffle/${eventId}/pool?prizeId=${special}`)).body
    .items;
  assert.equal(repeat.length, 501);
  assert.ok(repeat.some((p: { participantId: string }) => p.participantId === firstWinner));
  assert.equal(
    (await db('audit_logs').where({ entity_id: firstDraw.id, action: 'raffle.confirmed' })).length,
    1,
  );
  const winnerBefore = await db('raffle_winners').where('draw_id', firstDraw.id).first();
  const preview = (await post(`/raffle/${eventId}/selection`, { prizeId: special }).expect(200))
    .body;
  assert.equal(preview.draw, null);
  assert.equal(preview.selectedPrizeId, special);
  assert.equal(preview.waiting.prize.name, 'Repeat-friendly category');
  const recovered = (await operator.agent.get(`/api/raffle/${eventId}/state`).expect(200)).body;
  assert.equal(recovered.selectedPrizeId, special);
  assert.equal(recovered.draw, null);
  assert.deepEqual(await db('raffle_winners').where('draw_id', firstDraw.id).first(), winnerBefore);
  assert.equal((await db('raffle_draw_entries').where('draw_id', firstDraw.id)).length, 500);
});
test('claims persist without releasing stock; quantities cannot drop below awarded units', async () => {
  await post(`/raffle/${eventId}/draws/${firstDraw.id}/claim`).expect(200);
  await post(`/raffle/${eventId}/draws/${firstDraw.id}/claim`).expect(200);
  assert.equal(
    (await db('raffle_winners').where('draw_id', firstDraw.id).first()).status,
    'claimed',
  );
  await post(`/raffle/${eventId}/draws/${firstDraw.id}/redraw`, {
    prizeId,
    requestId: randomUUID(),
    reason: 'Claimed award cannot be replaced',
  }).expect(409);
  const second = await draw();
  await revealed(second.id);
  await confirm(second.id);
  const prize = (await admin.agent.get(`/api/prizes?eventId=${eventId}`)).body.items.find(
    (p: { id: string }) => p.id === prizeId,
  );
  assert.equal(prize.remaining, 0);
  await put(`/prizes/${prizeId}`, { ...prize, quantity: 1 }).expect(409);
  await post(`/raffle/${eventId}/draw`, { prizeId, requestId: randomUUID() }).expect(409);
  await assert.rejects(db('prizes').where('id', prizeId).update({ quantity: 1 }), {
    code: '23514',
  });
});
test('audited redraw requests stay idle until an explicit draw, preserve history and exclude the recipient', async () => {
  const current = (await admin.agent.get(`/api/raffle/${eventId}/state`)).body.draw as RaffleDraw;
  const oldWinner = (await db('raffle_winners').where('draw_id', current.id).first())
    .participant_id;
  await post(`/raffle/${eventId}/draws/${current.id}/redraw`, {
    prizeId,
    requestId: randomUUID(),
    reason: '',
  }).expect(400);
  const requestId = randomUUID(),
    result = await post(`/raffle/${eventId}/draws/${current.id}/redraw`, {
      prizeId,
      requestId,
      reason: 'Winner did not respond at the venue',
    }).expect(201);
  assert.equal(result.body.draw, null);
  assert.equal(result.body.selectedPrizeId, prizeId);
  assert.equal((await db('prizes').where('id', prizeId).first()).awarded_quantity, 1);
  const count = Number((await db('raffle_draws').count('* as n').first())!.n);
  const retry = await post(`/raffle/${eventId}/draws/${current.id}/redraw`, {
    prizeId,
    requestId,
    reason: 'Winner did not respond at the venue',
  }).expect(201);
  assert.equal(retry.body.draw, null);
  assert.equal(Number((await db('raffle_draws').count('* as n').first())!.n), count);
  const recovered = await raffleService(db, () => {}).state(eventId);
  assert.equal(recovered.draw, null);
  const idlePublic = (
    await supertest(app.app).get('/api/public/events/christmas-2026/raffle').expect(200)
  ).body;
  assert.equal(idlePublic.draw, null);
  const idlePool = (
    await admin.agent.get(`/api/raffle/${eventId}/pool?prizeId=${prizeId}`).expect(200)
  ).body.items;
  assert.ok(
    !idlePool.some((entry: { participantId: string }) => entry.participantId === oldWinner),
  );
  assert.deepEqual(
    idlePublic.waiting.wheelNames,
    idlePool.map((entry: { name: string }) => entry.name),
  );
  const replacement = await draw();
  assert.equal(replacement.previousDrawId, current.id);
  const publicView = (
    await supertest(app.app).get('/api/public/events/christmas-2026/raffle').expect(200)
  ).body.draw;
  assert.equal(publicView.previousDrawId, null);
  assert.equal(publicView.redrawReason, null);
  assert.equal(
    (await db('raffle_draws').where('id', current.id).first()).redraw_reason,
    'Winner did not respond at the venue',
  );
  assert.equal(
    (await db('raffle_draw_entries').where('draw_id', current.id)).length,
    current.poolSize,
  );
  assert.equal(
    await db('raffle_draw_entries')
      .where({ draw_id: replacement.id, participant_id: oldWinner })
      .first(),
    undefined,
  );
  assert.equal((await db('prizes').where('id', prizeId).first()).awarded_quantity, 2);
  await revealed(replacement.id);
  await confirm(replacement.id);
});
test('empty pools and failed replacements roll back all reservations/history changes', async () => {
  const current = (await admin.agent.get(`/api/raffle/${eventId}/state`)).body.draw as RaffleDraw;
  await db('participants').update({ status: 'inactive' });
  try {
    const prize = await newPrize('No eligible guests');
    await post(`/raffle/${eventId}/draw`, { prizeId: prize, requestId: randomUUID() }).expect(409);
    assert.equal((await db('prizes').where('id', prize).first()).awarded_quantity, 0);
    await post(`/raffle/${eventId}/draws/${current.id}/redraw`, {
      prizeId,
      requestId: randomUUID(),
      reason: 'No replacements available',
    }).expect(409);
    assert.equal((await db('raffle_draws').where('id', current.id).first()).status, 'confirmed');
    assert.equal(
      (await db('raffle_winners').where('draw_id', current.id).first()).status,
      'confirmed',
    );
    assert.equal((await db('prizes').where('id', prizeId).first()).awarded_quantity, 2);
  } finally {
    await db('participants').update({ status: 'active' });
  }
});
test('automatic confirmation waits for reveal; repeated draw request returns the persisted result', async () => {
  await eventSettings({ requireConfirmation: false });
  const prize = await newPrize('Automatic award'),
    requestId = randomUUID(),
    first = await draw(prize, requestId),
    retry = await draw(prize, requestId);
  assert.equal(first.id, retry.id);
  assert.equal(first.winner, null);
  const result = await revealed(first.id);
  assert.equal(result.status, 'confirmed');
  assert.equal(result.winner?.status, 'confirmed');
  assert.equal((await db('raffle_winners').where('draw_id', first.id)).length, 1);
  await post(`/raffle/${eventId}/draw`, { prizeId, requestId }).expect(409);
});

test('independent name lists parse full names or spaces and require admin, CSRF and a current version', async () => {
  assert.deepEqual(parsePickerNames(' Ana Santos, Ben Cruz\nCarla Reyes; ana santos, , '), [
    'Ana Santos',
    'Ben Cruz',
    'Carla Reyes',
  ]);
  assert.deepEqual(parsePickerNames(' Ana Ben\tCarla\nAna ', 'spaces'), ['Ana', 'Ben', 'Carla']);
  await supertest(app.app).get(`/api/name-picker/${eventId}`).expect(401);
  await staff.agent.get(`/api/name-picker/${eventId}`).expect(403);
  await operator.agent.get(`/api/name-picker/${eventId}`).expect(403);
  const input = {
    title: 'Holiday Lucky Names',
    names: ['Ana Santos', 'Ben Cruz', 'Carla Reyes', 'ana santos'],
    removePicked: true,
    version: 0,
  };
  await admin.agent.put(`/api/name-picker/${eventId}`).send(input).expect(403);
  await put(`/name-picker/${eventId}`, { ...input, title: '   ' }).expect(400);
  await put(`/name-picker/${eventId}`, { ...input, title: 'a'.repeat(151) }).expect(400);
  await put(`/name-picker/${eventId}`, { ...input, names: [] }).expect(400);
  await put(`/name-picker/${eventId}`, { ...input, names: [',;'] }).expect(400);
  await put(`/name-picker/${eventId}`, { ...input, names: Array(501).fill('Ana') }).expect(400);
  await put(`/name-picker/${eventId}`, { ...input, names: ['a'.repeat(121)] }).expect(400);
  const saved = (await put(`/name-picker/${eventId}`, input).expect(200))
    .body as NamePickerAdminState;
  assert.equal(saved.title, input.title);
  assert.deepEqual(saved.names, ['Ana Santos', 'Ben Cruz', 'Carla Reyes']);
  assert.equal(saved.list.version, 1);
  assert.equal(saved.list.spinDurationMs, 5000);
  await put(`/name-picker/${eventId}`, input).expect(409);
  const other = (
    await post('/events', {
      code: 'private-picker',
      name: 'Private name picker',
      venue: '',
      description: '',
      startsAt: '2020-01-01T18:00:00+08:00',
    }).expect(201)
  ).body.event;
  await supertest(app.app).get('/api/public/events/private-picker/name-picker').expect(404);
  await post(`/name-picker/${other.id}/pick`, { requestId: randomUUID(), version: 1 }).expect(409);
});

test('name picks persist once, freeze independent rosters, conceal selections until reveal and retain history across list resets', async () => {
  const counts = async () =>
    Promise.all(
      ['attendance', 'participants', 'raffle_draws', 'raffle_winners'].map(async (table) =>
        Number((await db(table).count('* as n').first())!.n),
      ),
    );
  const beforeCounts = await counts(),
    ids = Array.from({ length: 8 }, () => randomUUID()),
    responses = await Promise.all(
      ids.map((requestId) => post(`/name-picker/${eventId}/pick`, { requestId, version: 1 })),
    );
  assert.equal(responses.filter((response) => response.status === 201).length, 1);
  assert.equal(responses.filter((response) => response.status === 409).length, 7);
  const index = responses.findIndex((response) => response.status === 201),
    first = responses[index]!.body as NamePickerAdminState,
    id = first.draw!.id;
  assert.equal(first.draw!.winner, null);
  assert.equal(first.history.length, 0);
  assert.equal(first.names.length, 3);
  const retry = (
    await post(`/name-picker/${eventId}/pick`, { requestId: ids[index], version: 1 }).expect(201)
  ).body as NamePickerAdminState;
  assert.equal(retry.draw!.id, id);
  await put(`/name-picker/${eventId}`, {
    names: ['New name'],
    removePicked: true,
    version: 1,
  }).expect(409);
  const code = (await db('events').where('id', eventId).first()).code;
  const publicPending = (
    await supertest(app.app).get(`/api/public/events/${code}/name-picker`).expect(200)
  ).body as NamePickerState;
  assert.equal(publicPending.draw!.winner, null);
  assert.deepEqual(publicPending.names, first.names);
  assert.deepEqual(Object.keys(publicPending).sort(), ['draw', 'names', 'serverTime', 'title']);
  assert.deepEqual(Object.keys(publicPending.draw!).sort(), [
    'id',
    'revealAt',
    'startsAt',
    'targetSegment',
    'wheelNames',
    'winner',
  ]);
  await assert.rejects(
    db('name_picker_draws').where('id', id).update({ winner_ordinal: 0 }),
    /immutable/i,
  );
  await assert.rejects(db('name_picker_draws').where('id', id).delete(), /immutable/i);
  await delay(Math.max(0, Date.parse(first.draw!.revealAt) - Date.now()) + 50);
  const recovered = (await namePickerService(db).publicState(eventId)) as NamePickerState;
  assert.equal(recovered.title, 'Holiday Lucky Names');
  assert.ok(recovered.draw!.winner);
  assert.equal(
    recovered.draw!.winner!.name,
    recovered.draw!.wheelNames[recovered.draw!.winner!.segment],
  );
  assert.equal(recovered.names.length, 3);
  assert.ok(recovered.names.includes(recovered.draw!.winner!.name));
  await post(`/name-picker/${eventId}/pick`, { requestId: randomUUID(), version: 1 }).expect(409);
  const nextRequestId = randomUUID();
  const next = (
    await post(`/name-picker/${eventId}/pick`, {
      requestId: nextRequestId,
      version: 1,
      decision: { drawId: id, remove: true },
    }).expect(201)
  ).body as NamePickerAdminState;
  assert.deepEqual(
    next.draw!.wheelNames,
    recovered.names.filter((name) => name !== recovered.draw!.winner!.name),
  );
  assert.equal(next.draw!.wheelNames.length, 2);
  assert.equal(next.draw!.winner, null);
  const retriedNext = (
    await post(`/name-picker/${eventId}/pick`, {
      requestId: nextRequestId,
      version: 1,
      decision: { drawId: id, remove: true },
    }).expect(201)
  ).body;
  assert.equal(retriedNext.draw.id, next.draw!.id);
  await post(`/name-picker/${eventId}/pick`, {
    requestId: nextRequestId,
    version: 1,
    decision: { drawId: id, remove: false },
  }).expect(409);
  await delay(Math.max(0, Date.parse(next.draw!.revealAt) - Date.now()) + 50);
  await post(`/name-picker/${eventId}/pick`, {
    requestId: randomUUID(),
    version: 1,
    decision: { drawId: id, remove: true },
  }).expect(409);
  const kept = (
    await post(`/name-picker/${eventId}/pick`, {
      requestId: randomUUID(),
      version: 1,
      decision: { drawId: next.draw!.id, remove: false },
    }).expect(201)
  ).body as NamePickerAdminState;
  assert.deepEqual(kept.draw!.wheelNames, next.draw!.wheelNames);
  await delay(Math.max(0, Date.parse(kept.draw!.revealAt) - Date.now()) + 50);
  const saved = (
    await put(`/name-picker/${eventId}`, {
      names: ['Fresh Name'],
      removePicked: false,
      version: 1,
    }).expect(200)
  ).body as NamePickerAdminState;
  assert.equal(saved.draw, null);
  assert.deepEqual(saved.names, ['Fresh Name']);
  assert.equal(saved.history.length, 3);
  assert.equal(saved.list.removePicked, false);
  // A single retained name can win repeatedly, including after service recovery.
  for (let i = 0; i < 2; i++) {
    const pick = (
      await post(`/name-picker/${eventId}/pick`, {
        requestId: randomUUID(),
        version: saved.list.version,
      }).expect(201)
    ).body as NamePickerAdminState;
    assert.deepEqual(pick.draw!.wheelNames, ['Fresh Name']);
    await delay(Math.max(0, Date.parse(pick.draw!.revealAt) - Date.now()) + 50);
    const retained = (await namePickerService(db).state(eventId)) as NamePickerAdminState;
    assert.equal(retained.draw!.winner!.name, 'Fresh Name');
    assert.deepEqual(retained.names, ['Fresh Name']);
    assert.equal(retained.list.removePicked, false);
    assert.equal(retained.history.length, 4 + i);
  }
  assert.deepEqual(await counts(), beforeCounts);
  assert.equal((await db('name_picker_draws').where('id', id)).length, 1);
});

test('prize and name-picker durations persist independently and freeze into retry-safe draws', async () => {
  const input = {
    eventId,
    name: 'Longer prize spin',
    category: 'Minor Prize',
    quantity: 1,
    spinDurationMs: 8000,
  };
  await post('/prizes', { ...input, spinDurationMs: 4000 }).expect(400);
  const prize = (await post('/prizes', input).expect(201)).body.prize;
  assert.equal(prize.spinDurationMs, 8000);
  const requestId = randomUUID();
  const first = await draw(prize.id, requestId);
  assert.equal(Date.parse(first.revealAt) - Date.parse(first.startsAt), 5500);
  assert.equal(
    (await db('raffle_draws').where('id', first.id).first()).prize_snapshot.spinDurationMs,
    8000,
  );
  await put(`/prizes/${prize.id}`, { ...prize, spinDurationMs: 9000 }).expect(409);
  const retry = await draw(prize.id, requestId);
  assert.equal(retry.id, first.id);
  assert.equal(retry.revealAt, first.revealAt);
  assert.equal((await raffleService(db, () => {}).state(eventId)).draw!.revealAt, first.revealAt);

  const current = (await namePickerService(db).state(eventId)) as NamePickerAdminState;
  const list = {
    names: ['Independent A', 'Independent B'],
    removePicked: false,
    version: current.list.version,
    spinDurationMs: 12000,
  };
  await put(`/name-picker/${eventId}`, { ...list, spinDurationMs: 5500 }).expect(400);
  const saved = (await put(`/name-picker/${eventId}`, list).expect(200))
    .body as NamePickerAdminState;
  assert.equal(saved.list.spinDurationMs, 12000);
  const pickRequest = { requestId: randomUUID(), version: saved.list.version };
  const picked = (await post(`/name-picker/${eventId}/pick`, pickRequest).expect(201))
    .body as NamePickerAdminState;
  assert.equal(Date.parse(picked.draw!.revealAt) - Date.parse(picked.draw!.startsAt), 9500);
  assert.equal(picked.draw!.winner, null);
  await put(`/name-picker/${eventId}`, {
    ...list,
    version: saved.list.version,
    spinDurationMs: 15000,
  }).expect(409);
  const repeated = (await post(`/name-picker/${eventId}/pick`, pickRequest).expect(201))
    .body as NamePickerAdminState;
  assert.equal(repeated.draw!.id, picked.draw!.id);
  assert.equal(repeated.draw!.revealAt, picked.draw!.revealAt);
  const recovered = await namePickerService(db).state(eventId);
  assert.equal(recovered.draw!.revealAt, picked.draw!.revealAt);
});
