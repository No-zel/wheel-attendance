import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import supertest from 'supertest';
import sharp from 'sharp';
import type { AddressInfo } from 'node:net';
import { io as connect } from 'socket.io-client';
import { attendanceJoinedSchema, registrationPhotoMaxBytes } from '@wheel/shared';
import { createDb, migrationConfig } from '../src/database/db.js';
import { readEnv } from '../src/config/env.js';
import { createApplication } from '../src/app.js';
import { seedDevelopment } from '../src/database/seeds/development.js';
import { registerAttendance } from '../src/modules/attendance/registration.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test') || url === process.env.DATABASE_URL)
  throw new Error('A dedicated TEST_DATABASE_URL ending _test is required.');
const schema = `wheel_registration_${randomUUID().replaceAll('-', '')}`,
  owner = createDb(url),
  scoped = new URL(url),
  password = randomBytes(24).toString('hex');
scoped.searchParams.set('options', `-csearch_path=${schema}`);
const db = createDb(scoped.toString());
type Actor = { agent: ReturnType<typeof supertest.agent>; csrf: string };
let app: ReturnType<typeof createApplication>,
  admin: Actor,
  staff: Actor,
  guest: Actor,
  eventId: string,
  photo: Buffer;
async function actor(email?: string): Promise<Actor> {
  const agent = supertest.agent(app.app),
    csrf = (await agent.get('/api/auth/csrf')).body.csrfToken;
  if (!email) return { agent, csrf };
  const result = await agent
    .post('/api/auth/login')
    .set('X-CSRF-Token', csrf)
    .send({ email, password })
    .expect(200);
  return { agent, csrf: result.body.csrfToken };
}
function register(
  who: Actor,
  name: string,
  requestId = randomUUID(),
  image: Buffer | null = photo,
  adminRoute = false,
  department = 'Registration QA',
) {
  const request = who.agent
    .post(
      adminRoute
        ? `/api/attendance/${eventId}/register`
        : '/api/public/attendance/christmas-2026/register',
    )
    .set('X-CSRF-Token', who.csrf)
    .field('requestId', requestId)
    .field('name', name)
    .field('department', department);
  return image
    ? request.attach('photo', image, { filename: 'selfie.jpg', contentType: 'image/jpeg' })
    : request;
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
    10,
  );
  eventId = (await db('events').first()).id;
  await db('events')
    .where('id', eventId)
    .update({ registration_open: true, self_service_enabled: true });
  photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#dfc29b' } })
    .jpeg()
    .withMetadata()
    .toBuffer();
  app = createApplication(
    readEnv({
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_URL: scoped.toString(),
      SESSION_SECRET: randomBytes(48).toString('hex'),
    }),
    db,
  );
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  admin = await actor('admin@example.test');
  staff = await actor('staff@example.test');
  guest = await actor();
});
after(async () => {
  if (app) await app.close();
  await db.destroy();
  await owner.raw(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await owner.destroy();
});

test('self-registration validates required photo, image content, size, fields and CSRF without partial writes', async () => {
  const beforeCount = Number((await db('participants').count('* as count').first())!.count);
  await register(guest, 'Missing photo', randomUUID(), null).expect(400);
  await register(guest, 'Invalid photo', randomUUID(), Buffer.from('<svg>bad</svg>')).expect(400);
  await register(
    guest,
    'Oversized photo',
    randomUUID(),
    Buffer.alloc(registrationPhotoMaxBytes + 1),
  ).expect(400, { error: 'Upload one photo of at most 10 MB.' });
  await register(guest, '').expect(400);
  await guest.agent
    .post('/api/public/attendance/christmas-2026/register')
    .field('name', 'No CSRF')
    .expect(403);
  assert.equal(Number((await db('participants').count('* as count').first())!.count), beforeCount);
});
test('registration accepts photos above the previous 2 MB limit and still resizes them', async () => {
  const width = 2048;
  const height = 1600;
  const largePhoto = await sharp(Buffer.alloc(width * height * 3), {
    raw: { width, height, channels: 3 },
  })
    .png({ compressionLevel: 0 })
    .toBuffer();
  assert.ok(largePhoto.length > 2 * 1024 * 1024 && largePhoto.length <= registrationPhotoMaxBytes);
  const requestId = randomUUID();
  await register(guest, 'Large Upload Guest', requestId, largePhoto).expect(201);
  const record = await db('attendance').where('registration_request_id', requestId).first();
  assert.equal((await sharp(record.photo_data).metadata()).width, 512);
});
test('self-registration creates attendance and a sanitized private event photo atomically; retries are idempotent', async () => {
  const requestId = randomUUID(),
    first = await register(guest, 'María Isabel De la Cruz', requestId).expect(201),
    retry = await register(guest, 'María Isabel De la Cruz', requestId).expect(200);
  assert.equal(first.body.alreadyCheckedIn, false);
  assert.equal(retry.body.alreadyCheckedIn, true);
  assert.equal(first.body.checkedInAt, retry.body.checkedInAt);
  assert.deepEqual(Object.keys(first.body).sort(), ['alreadyCheckedIn', 'checkedInAt']);
  const record = await db('attendance').where('registration_request_id', requestId).first(),
    metadata = await sharp(record.photo_data).metadata();
  assert.equal(record.status, 'present');
  assert.equal(record.method, 'self_service');
  assert.equal(metadata.format, 'png');
  assert.ok(metadata.width! <= 512);
  assert.equal(metadata.exif, undefined);
  assert.equal(
    (
      await db('audit_logs').where({
        entity_id: record.participant_id,
        action: 'attendance.checked-in',
      })
    ).length,
    1,
  );
  await register(guest, 'Different person', requestId).expect(409);
  const pool = (
    await admin.agent.get(`/api/raffle/${eventId}/pool?prizeId=${(await db('prizes').first()).id}`)
  ).body.items;
  assert.ok(pool.some((entry: { name: string }) => entry.name === 'María Isabel De la Cruz'));
});
test('concurrent registrations serialize and prevent normalized-name duplicates', async () => {
  const requestId = randomUUID(),
    results = await Promise.all(
      Array.from({ length: 4 }, () => register(guest, 'Concurrent Guest', requestId)),
    );
  assert.equal(results.filter((response) => response.status === 201).length, 1);
  assert.equal(results.filter((response) => response.status === 200).length, 3);
  await register(
    guest,
    ' concurrent   guest ',
    randomUUID(),
    photo,
    false,
    'registration qa',
  ).expect(409);
  assert.equal((await db('attendance').where('registration_request_id', requestId)).length, 1);
});
test('admin registration records attendance directly; registration staff cannot create guests', async () => {
  await register(guest, 'Not authorized', randomUUID(), null, true).expect(401);
  await register(staff, 'Not admin', randomUUID(), null, true).expect(403);
  const requestId = randomUUID();
  await register(admin, 'Admin Assisted Guest', requestId, null, true).expect(201);
  const record = await db('attendance').where('registration_request_id', requestId).first();
  assert.equal(record.method, 'staff_assisted');
  assert.ok(record.recorded_by);
  assert.equal(record.photo_data, null);
});
test('photos and attendance directory are private; public and projector payloads omit photos', async () => {
  const listing = await admin.agent
    .get(`/api/attendance/${eventId}/entries?search=María`)
    .expect(200);
  assert.equal(listing.body.total, 1);
  const { id, photoUrl, photo_data } = listing.body.items[0];
  const path = `/api/attendance/${eventId}/${id}/photo`;
  assert.equal(photoUrl, path);
  assert.equal(photo_data, undefined);
  await guest.agent.get(path).expect(401);
  await staff.agent
    .get(path)
    .expect('Content-Type', /image\/png/)
    .expect(200);
  await admin.agent.get(path).expect(200);
  await guest.agent.get(`/api/attendance/${eventId}/entries`).expect(401);
  const state = await guest.agent.get('/api/public/events/christmas-2026/raffle').expect(200);
  assert.ok(!JSON.stringify(state.body).includes('photo'));
  assert.ok(!JSON.stringify(state.body).includes('registration_request_id'));
});
test('an existing assigned guest can register directly without duplicating the global profile', async () => {
  const person = await db('participants as p')
    .join('event_participants as ep', 'ep.participant_id', 'p.id')
    .join('departments as d', 'd.id', 'p.department_id')
    .where('ep.event_id', eventId)
    .whereNotExists(
      db('attendance as a')
        .select('id')
        .whereRaw('a.event_id=ep.event_id AND a.participant_id=p.id'),
    )
    .select('p.id', 'p.first_name', 'p.last_name', 'd.name as department')
    .first();
  const count = Number((await db('participants').count('* as count').first())!.count);
  await register(
    guest,
    `${person.first_name} ${person.last_name}`,
    randomUUID(),
    photo,
    false,
    person.department,
  ).expect(201);
  assert.equal(Number((await db('participants').count('* as count').first())!.count), count);
  assert.equal(
    (await db('attendance').where({ event_id: eventId, participant_id: person.id })).length,
    1,
  );
});
test('roster search finds employees without IDs and registration links the selected event entry', async () => {
  await admin.agent
    .post('/api/participants/import/commit')
    .set('X-CSRF-Token', admin.csrf)
    .send({
      eventId,
      rows: ['Operations', 'People'].map((department) => ({
        firstName: 'Morgan',
        lastName: 'Roster',
        department,
      })),
    })
    .expect(201);
  const matches = await guest.agent
    .post('/api/public/attendance/christmas-2026/roster')
    .set('X-CSRF-Token', guest.csrf)
    .send({ name: 'rOsTeR' })
    .expect(200);
  assert.deepEqual(
    matches.body.map((row: { name: string; department: string }) => [row.name, row.department]),
    [
      ['Morgan Roster', 'Operations'],
      ['Morgan Roster', 'People'],
    ],
  );
  const [operations, people] = matches.body;
  const [{ id: incompleteId }] = await db('participants')
    .insert({ first_name: 'Incomplete', last_name: 'Entry' })
    .returning('id');
  await db('event_participants').insert({ event_id: eventId, participant_id: incompleteId });
  const requestId = randomUUID();
  const submit = (id: string, retryId = requestId) =>
    guest.agent
      .post('/api/public/attendance/christmas-2026/register')
      .set('X-CSRF-Token', guest.csrf)
      .field('requestId', retryId)
      .field('rosterId', id)
      .attach('photo', photo, { filename: 'selfie.jpg', contentType: 'image/jpeg' });
  await assert.rejects(
    registerAttendance(
      db,
      eventId,
      { requestId: randomUUID(), rosterId: incompleteId },
      photo,
      null,
    ),
    { status: 400 },
  );
  assert.equal(
    await db('attendance').where({ event_id: eventId, participant_id: incompleteId }).first(),
    undefined,
  );
  await submit(randomUUID(), randomUUID()).expect(409);
  await submit(people.id).expect(201);
  await submit(people.id).expect(200);
  const key = { event_id: eventId, participant_id: people.id };
  const attendance = await db('attendance').where(key).first();
  assert.equal(attendance.status, 'present');
  const importBody = {
    eventId,
    rows: [{ firstName: 'Morgan', lastName: 'Roster', department: 'People', group: 'Team 2' }],
  };
  const preview = await admin.agent
    .post('/api/participants/import/preview')
    .set('X-CSRF-Token', admin.csrf)
    .send(importBody)
    .expect(200);
  assert.equal(preview.body.rows[0].state, 'update-group');
  await admin.agent
    .post('/api/participants/import/commit')
    .set('X-CSRF-Token', admin.csrf)
    .send(importBody)
    .expect(201);
  assert.equal((await db('event_participants').where(key).first()).group_name, 'Team 2');
  assert.equal((await db('attendance').where(key).first()).id, attendance.id);
  assert.equal(
    await db('attendance').where({ event_id: eventId, participant_id: operations.id }).first(),
    undefined,
  );
});

test('public arrival notices contain no identities and are emitted once after commit, never for retries', async () => {
  const socket = connect(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}`, {
      autoConnect: false,
      forceNew: true,
    }),
    notices: unknown[] = [];
  try {
    socket.on('attendance:joined', (notice: unknown) => notices.push(notice));
    await new Promise<void>((resolve) => {
      socket.once('connect', resolve);
      socket.connect();
    });
    assert.equal(
      (
        await socket
          .timeout(3000)
          .emitWithAck('event:subscribe', { code: 'christmas-2026', audience: 'public' })
      ).ok,
      true,
    );
    const received = new Promise<unknown>((resolve) => socket.once('attendance:joined', resolve)),
      requestId = randomUUID();
    await register(admin, 'Private Arrival Name', requestId, null, true).expect(201);
    const notice = attendanceJoinedSchema.parse(await received);
    assert.deepEqual(Object.keys(notice), ['id']);
    const saved = await db('attendance').where('registration_request_id', requestId).first();
    assert.ok(saved);
    assert.notEqual(notice.id, saved.id);
    await register(admin, 'Private Arrival Name', requestId, null, true).expect(200);
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(notices.length, 1);
  } finally {
    socket.disconnect();
  }
});

test('closure and disabled self-registration reject new guests; live draws allow arrivals without changing the saved pool', async () => {
  await db('events').where('id', eventId).update({ registration_open: false });
  await register(guest, 'Closed Guest').expect(409);
  await register(admin, 'Closed Admin', randomUUID(), null, true).expect(409);
  await db('events')
    .where('id', eventId)
    .update({ registration_open: true, self_service_enabled: false });
  await register(guest, 'Disabled Guest').expect(409);
  await db('events').where('id', eventId).update({ self_service_enabled: true });
  const prizeId = (await db('prizes').first()).id;
  await admin.agent
    .post(`/api/raffle/${eventId}/draw`)
    .set('X-CSRF-Token', admin.csrf)
    .send({ prizeId, requestId: randomUUID() })
    .expect(201);
  const count = Number((await db('attendance').count('* as count').first())!.count);
  const draw = await db('raffle_draws')
      .where('event_id', eventId)
      .orderBy('starts_at', 'desc')
      .first(),
    entries = await db('raffle_draw_entries').where('draw_id', draw.id).orderBy('ordinal'),
    winner = await db('raffle_winners').where('draw_id', draw.id).first();
  await Promise.all([
    register(guest, 'During Draw').expect(201),
    register(admin, 'Admin During Draw', randomUUID(), null, true).expect(201),
  ]);
  assert.equal(Number((await db('attendance').count('* as count').first())!.count), count + 2);
  assert.deepEqual(
    await db('raffle_draw_entries').where('draw_id', draw.id).orderBy('ordinal'),
    entries,
  );
  assert.deepEqual(await db('raffle_winners').where('draw_id', draw.id).first(), winner);
  const preview = (await admin.agent.get(`/api/raffle/${eventId}/pool?prizeId=${prizeId}`)).body
    .items;
  assert.equal(preview.length, entries.length);
  assert.ok(
    !preview.some((entry: { name: string }) =>
      ['During Draw', 'Admin During Draw'].includes(entry.name),
    ),
  );
});
