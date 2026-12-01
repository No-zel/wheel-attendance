import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import supertest from 'supertest';
import sharp from 'sharp';
import { zipSync, strToU8 } from 'fflate';
import { io as connect, type Socket } from 'socket.io-client';
import { readEnv } from '../src/config/env.js';
import { createDb, migrationConfig } from '../src/database/db.js';
import { seedDevelopment } from '../src/database/seeds/development.js';
import { createApplication } from '../src/app.js';
import type { EventSummary, ParticipantInput } from '@wheel/shared';
const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test') || url === process.env.DATABASE_URL)
  throw new Error('A dedicated TEST_DATABASE_URL ending _test is required.');
const schema = `wheel_management_${randomUUID().replaceAll('-', '')}`,
  owner = createDb(url),
  scoped = new URL(url);
scoped.searchParams.set('options', `-csearch_path=${schema}`);
const db = createDb(scoped.toString()),
  password = randomBytes(24).toString('hex');
let app: ReturnType<typeof createApplication>,
  eventId: string,
  eventCode: string,
  stationId: string,
  otherEvent: EventSummary,
  baseUrl: string;
type Agent = ReturnType<typeof supertest.agent>;
let admin: { agent: Agent; csrf: string },
  staff: { agent: Agent; csrf: string },
  guest: { agent: Agent; csrf: string };
const sockets: Socket[] = [];
async function authenticated(email: string) {
  const agent = supertest.agent(app.app),
    token = await agent.get('/api/auth/csrf').expect(200);
  const result = await agent
    .post('/api/auth/login')
    .set('X-CSRF-Token', token.body.csrfToken)
    .send({ email, password })
    .expect(200);
  return { agent, csrf: result.body.csrfToken as string };
}
function post(actor: { agent: Agent; csrf: string }, path: string, body: object) {
  return actor.agent.post(path).set('X-CSRF-Token', actor.csrf).send(body);
}
function put(actor: { agent: Agent; csrf: string }, path: string, body: object) {
  return actor.agent.put(path).set('X-CSRF-Token', actor.csrf).send(body);
}
const profile = (suffix: string): ParticipantInput => ({
  employeeId: `TEST-${suffix}`,
  firstName: 'Test',
  middleName: '',
  lastName: suffix,
  department: 'Testing',
  position: '',
  status: 'active',
});
async function participant(suffix: string, employee = true) {
  const input = profile(suffix);
  if (!employee) input.employeeId = null;
  return (await post(admin, '/api/participants', { ...input, eventId }).expect(201)).body
    .id as string;
}
async function credentials(id: string) {
  return (await post(admin, `/api/participants/${id}/credentials`, { eventId }).expect(200))
    .body as { identifier: string; credential: string; qrToken: string };
}
async function open(registrationOpen = true, selfServiceEnabled = true) {
  const current = (await admin.agent.get('/api/events').expect(200)).body.items.find(
    (e: EventSummary) => e.id === eventId,
  );
  await put(admin, `/api/events/${eventId}`, {
    ...current,
    registrationOpen,
    selfServiceEnabled,
  }).expect(200);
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
  const event = await db('events').first();
  eventId = event.id;
  eventCode = event.code;
  stationId = (await db('stations').first()).id;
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
  baseUrl = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  admin = await authenticated('admin@example.test');
  staff = await authenticated('staff@example.test');
  const agent = supertest.agent(app.app),
    token = await agent.get('/api/auth/csrf').expect(200);
  guest = { agent, csrf: token.body.csrfToken };
});
after(async () => {
  sockets.forEach((s) => s.disconnect());
  if (app) await app.close();
  await db.destroy();
  await owner.raw(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await owner.destroy();
});

test('event create/edit/status is authorized, versioned and preserves event history', async () => {
  const input = {
    code: 'next-celebration',
    name: 'Next celebration',
    startsAt: '2027-01-15T18:00:00+08:00',
    venue: 'Garden',
    description: 'Future event',
    theme: 'classic',
  };
  await post(staff, '/api/events', input).expect(403);
  otherEvent = (await post(admin, '/api/events', input).expect(201)).body.event;
  await put(admin, `/api/events/${otherEvent.id}`, {
    ...otherEvent,
    name: 'Revised celebration',
  }).expect(200);
  await put(admin, `/api/events/${otherEvent.id}`, { ...otherEvent, name: 'Stale edit' }).expect(
    409,
  );
  await post(admin, `/api/events/${otherEvent.id}/status`, { status: 'active' }).expect(200);
  assert.equal((await db('events').where('id', eventId).first()).status, 'draft');
  assert.equal(
    Number((await db('attendance').where('event_id', eventId).count('* as count').first())!.count),
    360,
  );
  await post(admin, `/api/events/${eventId}/status`, { status: 'active' }).expect(200);
  await open();
});
test('participant CRUD, guest profiles, existing assignments and duplicate detection', async () => {
  const id = await participant('CRUD');
  await post(admin, '/api/participants', {
    ...profile('crud'),
    employeeId: 'test-crud',
    eventId,
  }).expect(409);
  const before = (
    await admin.agent.get(`/api/participants?eventId=${eventId}&search=TEST-CRUD`).expect(200)
  ).body.items[0];
  await put(admin, `/api/participants/${id}`, {
    ...profile('CRUD'),
    firstName: 'Updated',
    eventId,
    version: before.version,
  }).expect(204);
  await put(admin, `/api/participants/${id}`, {
    ...profile('CRUD'),
    eventId,
    version: before.version,
  }).expect(409);
  await post(admin, `/api/participants/${id}/assign`, { eventId: otherEvent.id }).expect(204);
  const other = (await admin.agent.get(`/api/participants?eventId=${otherEvent.id}`).expect(200))
    .body;
  assert.equal(other.total, 1);
  await admin.agent
    .delete(`/api/participants/${id}/assignment`)
    .set('X-CSRF-Token', admin.csrf)
    .send({ eventId: otherEvent.id })
    .expect(204);
  const guestId = await participant('Guest', false);
  assert.equal((await db('participants').where('id', guestId).first()).employee_id, null);
  await post(staff, '/api/participants', { ...profile('NoAccess'), eventId }).expect(403);
});
test('credentials are event scoped, hashed, rotated and never in public/directory responses', async () => {
  const id = await participant('Credentials'),
    first = await credentials(id),
    second = await credentials(id);
  const record = await db('event_participants')
    .where({ event_id: eventId, participant_id: id })
    .first();
  assert.notEqual(record.credential_hash, second.credential);
  assert.notEqual(record.qr_token_hash, second.qrToken);
  assert.equal(record.credential_hash.length, 64);
  await post(guest, `/api/public/attendance/${eventCode}/check-in`, {
    token: first.qrToken,
  }).expect(400);
  await post(guest, `/api/public/attendance/${eventCode}/check-in`, {
    identifier: second.identifier,
  }).expect(400);
  const success = await post(guest, `/api/public/attendance/${eventCode}/check-in`, {
    identifier: second.identifier,
    credential: second.credential,
  }).expect(200);
  assert.equal(success.body.alreadyCheckedIn, false);
  assert.equal(success.body.name, undefined);
  const directory = await admin.agent
    .get(`/api/participants?eventId=${eventId}&search=TEST-Credentials`)
    .expect(200);
  assert.equal(directory.body.items[0].credential_hash, undefined);
  assert.equal(
    (
      await db('audit_logs')
        .where('entity_id', id)
        .where('action', 'attendance.credentials-rotated')
    ).length,
    2,
  );
});
test('closed registration, disabled self service, inactive profiles and invalid tokens fail closed', async () => {
  const id = await participant('Closed'),
    key = await credentials(id);
  await open(false);
  await post(guest, `/api/public/attendance/${eventCode}/check-in`, { token: key.qrToken }).expect(
    409,
  );
  await open(true, false);
  await post(guest, `/api/public/attendance/${eventCode}/check-in`, { token: key.qrToken }).expect(
    409,
  );
  await open();
  await db('participants').where('id', id).update({ status: 'inactive' });
  await post(guest, `/api/public/attendance/${eventCode}/check-in`, { token: key.qrToken }).expect(
    400,
  );
  await db('participants').where('id', id).update({ status: 'active' });
  await post(guest, `/api/public/attendance/${eventCode}/check-in`, {
    token: randomBytes(32).toString('base64url'),
  }).expect(400);
  assert.equal(
    await db('attendance').where({ event_id: eventId, participant_id: id }).first(),
    undefined,
  );
});
test('20 simultaneous public/staff check-ins create one durable record and one check-in audit', async () => {
  const id = await participant('Concurrent'),
    key = await credentials(id);
  const results = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      i % 2
        ? post(guest, `/api/public/attendance/${eventCode}/check-in`, { token: key.qrToken })
        : post(staff, `/api/attendance/${eventId}/check-in`, { participantId: id, stationId }),
    ),
  );
  assert.ok(results.every((r) => r.status === 200));
  assert.equal(results.filter((r) => r.body.alreadyCheckedIn === false).length, 1);
  assert.equal(new Set(results.map((r) => r.body.checkedInAt)).size, 1);
  assert.equal(
    Number(
      (await db('attendance')
        .where({ event_id: eventId, participant_id: id })
        .count('* as count')
        .first())!.count,
    ),
    1,
  );
  assert.equal(
    (await db('audit_logs').where({ entity_id: id, action: 'attendance.checked-in' })).length,
    1,
  );
});
test('staff check-in records staff/station and rejects a station from another event', async () => {
  const id = await participant('Staff');
  await post(staff, `/api/attendance/${eventId}/check-in`, {
    participantId: id,
    stationId: randomUUID(),
  }).expect(400);
  await post(staff, `/api/attendance/${eventId}/check-in`, { participantId: id, stationId }).expect(
    200,
  );
  const row = await db('attendance').where({ event_id: eventId, participant_id: id }).first();
  assert.equal(row.station_id, stationId);
  assert.equal(row.method, 'staff_assisted');
  assert.equal(row.recorded_by, (await db('users').where('role', 'registration_staff').first()).id);
});
test('attendance corrections require admin, a reason and current version and preserve original record', async () => {
  const id = await participant('Correction'),
    key = await credentials(id);
  await post(staff, `/api/attendance/${eventId}/check-in`, { participantId: id, stationId }).expect(
    200,
  );
  const original = await db('attendance').where({ event_id: eventId, participant_id: id }).first();
  const path = `/api/attendance/${eventId}/${id}/correction`;
  await post(staff, path, { status: 'voided', reason: 'Wrong participant', version: 1 }).expect(
    403,
  );
  await post(admin, path, { status: 'voided', reason: '', version: 1 }).expect(400);
  await post(admin, path, {
    status: 'voided',
    reason: 'Wrong participant selected',
    version: 1,
  }).expect(204);
  await post(guest, `/api/public/attendance/${eventCode}/check-in`, { token: key.qrToken }).expect(
    409,
  );
  await post(admin, path, {
    status: 'present',
    reason: 'Verified at welcome desk',
    version: 1,
  }).expect(409);
  await post(admin, path, {
    status: 'present',
    reason: 'Verified at welcome desk',
    version: 2,
  }).expect(204);
  const history = (await admin.agent.get(`/api/attendance/${eventId}/${id}/history`).expect(200))
    .body;
  assert.equal(history.record.version, 3);
  assert.equal(
    history.items.filter((i: { action: string }) => i.action === 'attendance.corrected').length,
    2,
  );
  assert.equal(history.record.checkedInAt, original.checked_in_at.toISOString());
  await admin.agent
    .delete(`/api/participants/${id}/assignment`)
    .set('X-CSRF-Token', admin.csrf)
    .send({ eventId })
    .expect(409);
});
test('CSV preview detects invalid and duplicate rows; commit revalidates and is atomic', async () => {
  const rows = [
    profile('Import'),
    profile('Import'),
    { ...profile('Bad'), firstName: '' },
    { ...profile('Assigned'), employeeId: 'DEMO-0001' },
  ];
  const result = (
    await post(admin, '/api/participants/import/preview', { eventId, rows }).expect(200)
  ).body;
  assert.equal(result.ready, 1);
  assert.equal(result.rejected, 3);
  await post(admin, '/api/participants/import/commit', { eventId, rows }).expect(409);
  assert.equal(await db('participants').where('employee_id', 'TEST-Import').first(), undefined);
  const ready = result.rows
    .filter((r: { state: string }) => r.state === 'ready')
    .map((r: { data: unknown }) => r.data);
  await post(admin, '/api/participants/import/commit', { eventId, rows: ready }).expect(201);
  await post(admin, '/api/participants/import/commit', { eventId, rows: ready }).expect(409);
  const assigned = (
    await post(admin, '/api/participants/import/preview', {
      eventId: otherEvent.id,
      rows: [{ ...profile('Existing'), employeeId: 'DEMO-0001' }],
    }).expect(200)
  ).body;
  assert.equal(assigned.rows[0].state, 'assign');
  await post(admin, '/api/participants/import/commit', {
    eventId: otherEvent.id,
    rows: [assigned.rows[0].data],
  }).expect(201);
  assert.equal(
    (await db('participants').where('employee_id', 'DEMO-0001').first()).first_name,
    'Alex',
  );
});
test('CSV upload handles BOM/quoted cells and rejects invalid, oversized and unauthorized uploads', async () => {
  const path = '/api/participants/import/file';
  const result = await admin.agent
    .post(path)
    .set('X-CSRF-Token', admin.csrf)
    .attach(
      'file',
      Buffer.from('\uFEFFStaff ID,Given,Family\r\n001,"Alex, Jr.",Example\r\n'),
      'guests.csv',
    )
    .expect(200);
  assert.equal(result.body.rows[0][0], '001');
  assert.equal(result.body.rows[0][1], 'Alex, Jr.');
  await admin.agent
    .post(path)
    .set('X-CSRF-Token', admin.csrf)
    .attach('file', Buffer.from('a,a\nx,y'), 'bad.csv')
    .expect(400);
  await admin.agent
    .post(path)
    .set('X-CSRF-Token', admin.csrf)
    .attach('file', Buffer.alloc(2 * 1024 * 1024 + 1), 'big.csv')
    .expect(400);
  await staff.agent
    .post(path)
    .set('X-CSRF-Token', staff.csrf)
    .attach('file', Buffer.from('a,b\nx,y'), 'guests.csv')
    .expect(403);
});
function workbook() {
  return Buffer.from(
    zipSync({
      '[Content_Types].xml': strToU8(
        '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
      ),
      'xl/workbook.xml': strToU8(
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Guests" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
      'xl/_rels/workbook.xml.rels': strToU8(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
      ),
      'xl/worksheets/sheet1.xml': strToU8(
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>First name</t></is></c><c r="B1" t="inlineStr"><is><t>Last name</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Excel</t></is></c><c r="B2" t="inlineStr"><is><t>Guest</t></is></c></row></sheetData></worksheet>',
      ),
    }),
  );
}
test('XLSX upload parses a real workbook and rejects malformed ZIPs', async () => {
  const path = '/api/participants/import/file';
  const result = await admin.agent
    .post(path)
    .set('X-CSRF-Token', admin.csrf)
    .attach('file', workbook(), 'guests.xlsx')
    .expect(200);
  assert.deepEqual(result.body.rows, [['Excel', 'Guest']]);
  await admin.agent
    .post(path)
    .set('X-CSRF-Token', admin.csrf)
    .attach('file', Buffer.from('not a zip'), 'bad.xlsx')
    .expect(400);
});
test('logo upload validates content, sanitizes metadata and keeps draft branding private', async () => {
  const image = await sharp({
    create: { width: 32, height: 32, channels: 3, background: '#561c24' },
  })
    .jpeg()
    .toBuffer();
  await admin.agent
    .post(`/api/events/${eventId}/logo`)
    .set('X-CSRF-Token', admin.csrf)
    .attach('file', image, 'logo.jpg')
    .expect(204);
  const result = await supertest(app.app).get(`/api/public/events/${eventCode}/logo`).expect(200);
  assert.match(result.headers['content-type'] ?? '', /image\/png/);
  assert.equal((await sharp(result.body).metadata()).width, 32);
  await admin.agent
    .post(`/api/events/${eventId}/logo`)
    .set('X-CSRF-Token', admin.csrf)
    .attach('file', Buffer.from('<svg onload="alert(1)"/>'), 'fake.png')
    .expect(400);
  await supertest(app.app).get(`/api/public/events/${otherEvent.code}/logo`).expect(404);
});
test('station management, attendance filters and CSV export enforce permissions and spreadsheet escaping', async () => {
  const station = (
    await post(admin, `/api/attendance/${eventId}/stations`, { name: 'North entrance' }).expect(201)
  ).body.station;
  await post(staff, `/api/attendance/${eventId}/stations`, { name: 'Forbidden' }).expect(403);
  await put(admin, `/api/attendance/${eventId}/stations/${station.id}`, { active: false }).expect(
    204,
  );
  const id = await participant('=Formula'),
    p = await db('participants').where('id', id).first();
  await db('participants').where('id', id).update({ first_name: '=HYPERLINK("example")' });
  await post(staff, `/api/attendance/${eventId}/check-in`, {
    participantId: id,
    stationId: station.id,
  }).expect(400);
  const absent = await admin.agent
    .get(`/api/participants?eventId=${eventId}&department=Testing&attendance=absent`)
    .expect(200);
  assert.ok(absent.body.items.every((p: { present: boolean }) => !p.present));
  const csv = await admin.agent.get(`/api/attendance/${eventId}/export?status=absent`).expect(200);
  assert.match(csv.text, /'=HYPERLINK/);
  assert.match(csv.headers['content-type'] ?? '', /text\/csv/);
  await staff.agent.get(`/api/attendance/${eventId}/export`).expect(403);
  await db('participants').where('id', id).update({ first_name: p.first_name });
});
test('committed check-ins notify public rooms without leaking identities', async () => {
  const client = connect(baseUrl, { autoConnect: false, forceNew: true, reconnection: false });
  sockets.push(client);
  await new Promise<void>((resolve) => {
    client.once('connect', resolve);
    client.connect();
  });
  const ack = await client
    .timeout(3000)
    .emitWithAck('event:subscribe', { code: eventCode, audience: 'public' });
  assert.equal(ack.ok, true);
  const id = await participant('Socket');
  const message = new Promise<unknown[]>((resolve) =>
    client.once('attendance:stats', (...args: unknown[]) => resolve(args)),
  );
  await post(staff, `/api/attendance/${eventId}/check-in`, { participantId: id, stationId }).expect(
    200,
  );
  assert.deepEqual(await message, []);
  assert.ok(await db('attendance').where({ event_id: eventId, participant_id: id }).first());
});
test('closing registration serializes with in-flight arrivals and rejects subsequent check-ins', async () => {
  const ids = await Promise.all(Array.from({ length: 10 }, (_, i) => participant(`Closing-${i}`)));
  const current = (await admin.agent.get('/api/events').expect(200)).body.items.find(
    (e: EventSummary) => e.id === eventId,
  );
  const results = await Promise.all([
    put(admin, `/api/events/${eventId}`, { ...current, registrationOpen: false }),
    ...ids.map((id) =>
      post(staff, `/api/attendance/${eventId}/check-in`, { participantId: id, stationId }),
    ),
  ]);
  assert.equal(results[0]!.status, 200);
  for (const [i, response] of results.slice(1).entries()) {
    assert.ok([200, 409].includes(response.status));
    const record = await db('attendance')
      .where({ event_id: eventId, participant_id: ids[i] })
      .first();
    assert.equal(!!record, response.status === 200);
  }
  await post(staff, `/api/attendance/${eventId}/check-in`, {
    participantId: ids[0],
    stationId,
  }).expect(409);
  await open();
});

test('public attendance attempts are rate limited', async () => {
  let limited = false;
  for (let i = 0; i < 35; i++) {
    const response = await post(guest, `/api/public/attendance/${eventCode}/check-in`, {
      token: randomBytes(32).toString('base64url'),
    });
    if (response.status === 429) {
      limited = true;
      break;
    }
    assert.equal(response.status, 400);
  }
  assert.equal(limited, true);
});

test('archiving closes registration, rejects further writes and preserves assigned records', async () => {
  await post(admin, `/api/events/${otherEvent.id}/status`, { status: 'archived' }).expect(200);
  const row = await db('events').where('id', otherEvent.id).first();
  assert.equal(row.registration_open, false);
  await post(admin, '/api/participants', { ...profile('Archived'), eventId: otherEvent.id }).expect(
    409,
  );
  assert.equal(
    Number(
      (await db('event_participants').where('event_id', otherEvent.id).count('* as count').first())!
        .count,
    ),
    1,
  );
});
