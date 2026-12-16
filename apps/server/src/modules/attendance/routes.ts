import { Router, type RequestHandler } from 'express';
import type { Knex } from 'knex';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import {
  registrationInputSchema,
  registrationPhotoMaxBytes,
  registrationPhotoMaxMB,
  registrationRosterSearchSchema,
} from '@wheel/shared';
import { requireRoles } from '../../middleware/security.js';
import { HttpError } from '../../middleware/errors.js';
import { audit } from '../../utils/audit.js';
import type { Notify } from '../events/routes.js';
import { eventRepository } from '../events/repository.js';
import { lockEvent, assertEditable } from '../events/management.js';
import { checkIn, correctAttendance } from './service.js';
import { readWelcomeFeed, registerAttendance } from './registration.js';
import { attendanceRepository } from './repository.js';
const registrationUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: registrationPhotoMaxBytes,
    files: 1,
    fields: 3,
    parts: 4,
    fieldSize: 1024,
  },
}).single('photo');
const uploadRegistrationPhoto: RequestHandler = (req, res, next) => {
  registrationUpload(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      return next(new HttpError(400, `Upload one photo of at most ${registrationPhotoMaxMB} MB.`));
    }
    next(error);
  });
};
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const publicSchema = z.union([
  z.object({ token: tokenSchema }),
  z.object({
    identifier: z.string().trim().min(1).max(80),
    credential: z.string().min(1).max(100),
  }),
]);
export function publicAttendanceRoutes(db: Knex, notify: Notify) {
  const router = Router();
  router.post(
    '/:code/roster',
    rateLimit({ windowMs: 60000, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false }),
    async (req, res) => {
      const code = z.string().min(1).max(80).parse(req.params.code),
        { name } = registrationRosterSearchSchema.parse(req.body);
      const matches = await db.transaction(
        async (tx) => {
          const event = await eventRepository(tx).byCode(code);
          if (!event?.registration_open || !event.self_service_enabled)
            throw new HttpError(404, 'Self-registration is unavailable.');
          return attendanceRepository(tx).rosterMatches(event.id, name);
        },
        { isolationLevel: 'repeatable read', readOnly: true },
      );
      res.json(matches);
    },
  );
  router.post(
    '/:code/register',
    rateLimit({
      windowMs: 60000,
      limit: 20,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: {
        error: 'Too many registration attempts. Please wait a minute or see the event team.',
      },
    }),
    uploadRegistrationPhoto,
    async (req, res) => {
      const code = z.string().min(1).max(80).parse(req.params.code),
        event = await eventRepository(db).byCode(code);
      if (!event) throw new HttpError(404, 'This event is unavailable.');
      const result = await registerAttendance(
        db,
        event.id,
        registrationInputSchema.parse(req.body),
        req.file?.buffer,
        null,
      );
      notify(event.id);
      if (!result.alreadyCheckedIn) notify(event.id, 'attendance:joined');
      res.status(result.alreadyCheckedIn ? 200 : 201).json(result);
    },
  );
  router.post(
    '/:code/check-in',
    rateLimit({
      windowMs: 60000,
      limit: 30,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: {
        error: 'Too many check-in attempts. Please wait a minute or see the registration team.',
      },
    }),
    async (req, res) => {
      const input = publicSchema.parse(req.body),
        code = z.string().min(1).max(80).parse(req.params.code),
        event = await eventRepository(db).byCode(code);
      if (!event) throw new HttpError(404, 'This event is unavailable.');
      const result = await checkIn(db, event.id, input, null);
      notify(event.id);
      if (!result.alreadyCheckedIn) notify(event.id, 'attendance:joined');
      res.json(result);
    },
  );
  return router;
}
export const csvCell = (value: unknown) => {
  let text = value == null ? '' : String(value);
  if (/^\s*[=+\-@]|^[\t\r\n]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
};
export function attendanceRoutes(db: Knex, notify: Notify) {
  const router = Router();
  router.use(requireRoles('admin', 'registration_staff'));
  router.get('/:eventId/welcome', async (req, res) => {
    const eventId = z.uuid().parse(req.params.eventId);
    const cursor = z
      .string()
      .regex(/^\d{1,19}$/)
      .pipe(z.string().refine((value) => BigInt(value) <= 9223372036854775807n))
      .optional()
      .parse(req.query.cursor);
    res.json(await readWelcomeFeed(db, eventId, cursor));
  });
  router.get('/:eventId/entries', async (req, res) => {
    const eventId = z.uuid().parse(req.params.eventId),
      input = z
        .object({
          search: z.string().max(100).default(''),
          department: z.string().max(100).default(''),
          status: z.enum(['all', 'present', 'voided']).default('all'),
          page: z.coerce.number().int().min(1).max(100000).default(1),
        })
        .parse(req.query);
    res.json(
      await attendanceRepository(db).list(
        eventId,
        input.search,
        input.department,
        input.status,
        input.page,
      ),
    );
  });
  router.get('/:eventId/:participantId/photo', async (req, res) => {
    const record = await attendanceRepository(db).photo(
      z.uuid().parse(req.params.eventId),
      z.uuid().parse(req.params.participantId),
    );
    if (!record?.photo_data) throw new HttpError(404, 'Registration photo not found.');
    res.type('image/png').send(record.photo_data);
  });
  router.post(
    '/:eventId/register',
    requireRoles('admin'),
    uploadRegistrationPhoto,
    async (req, res) => {
      const eventId = z.uuid().parse(req.params.eventId),
        result = await registerAttendance(
          db,
          eventId,
          registrationInputSchema.parse(req.body),
          req.file?.buffer,
          req.user!.id,
        );
      notify(eventId);
      if (!result.alreadyCheckedIn) notify(eventId, 'attendance:joined');
      res.status(result.alreadyCheckedIn ? 200 : 201).json(result);
    },
  );
  router.get('/:eventId/stations', async (req, res) => {
    const eventId = z.uuid().parse(req.params.eventId);
    res.json({
      items: await db('stations')
        .where('event_id', eventId)
        .select('id', 'name', 'active')
        .orderBy('name'),
    });
  });
  router.post('/:eventId/stations', requireRoles('admin'), async (req, res) => {
    const eventId = z.uuid().parse(req.params.eventId),
      { name } = z.object({ name: z.string().trim().min(1).max(100) }).parse(req.body);
    const station = await db.transaction(async (tx) => {
      assertEditable(await lockEvent(tx, eventId));
      const [row] = await tx('stations')
        .insert({ event_id: eventId, name })
        .returning(['id', 'name', 'active']);
      await audit(tx, req.user!.id, eventId, 'station.created', 'station', row.id, { name });
      return row;
    });
    notify(eventId, 'station:updated');
    res.status(201).json({ station });
  });
  router.put('/:eventId/stations/:id', requireRoles('admin'), async (req, res) => {
    const eventId = z.uuid().parse(req.params.eventId),
      id = z.uuid().parse(req.params.id),
      { active } = z.object({ active: z.boolean() }).parse(req.body);
    await db.transaction(async (tx) => {
      assertEditable(await lockEvent(tx, eventId));
      const count = await tx('stations').where({ event_id: eventId, id }).update({ active });
      if (!count) throw new HttpError(404, 'Station not found.');
      await audit(tx, req.user!.id, eventId, 'station.updated', 'station', id, { active });
    });
    notify(eventId, 'station:updated');
    res.status(204).end();
  });
  router.post('/:eventId/check-in', async (req, res) => {
    const eventId = z.uuid().parse(req.params.eventId),
      input = z
        .union([
          z.object({ participantId: z.uuid(), stationId: z.uuid() }),
          z.object({ token: tokenSchema, stationId: z.uuid() }),
        ])
        .parse(req.body);
    const result = await checkIn(db, eventId, input, req.user!.id);
    notify(eventId);
    if (!result.alreadyCheckedIn) notify(eventId, 'attendance:joined');
    res.json(result);
  });
  router.get('/:eventId/stats', async (req, res) => {
    const eventId = z.uuid().parse(req.params.eventId);
    const [row] = await db('event_participants as ep')
      .leftJoin('attendance as a', function () {
        this.on('a.event_id', '=', 'ep.event_id').andOn(
          'a.participant_id',
          '=',
          'ep.participant_id',
        );
      })
      .where('ep.event_id', eventId)
      .select(
        db.raw('count(*)::integer as total'),
        db.raw("count(*) filter (where a.status='present')::integer as present"),
      );
    res.json(row);
  });
  router.use(requireRoles('admin'));
  router.get('/:eventId/export', async (req, res) => {
    const eventId = z.uuid().parse(req.params.eventId),
      status = z
        .enum(['all', 'present', 'absent', 'voided'])
        .default('all')
        .parse(req.query.status),
      recordedOnly =
        z.enum(['true', 'false']).default('false').parse(req.query.recordedOnly) === 'true';
    if (!(await db('events').where('id', eventId).first()))
      throw new HttpError(404, 'Event not found.');
    const query = db('event_participants as ep')
      .join('participants as p', 'p.id', 'ep.participant_id')
      .leftJoin('departments as d', 'd.id', 'p.department_id')
      .leftJoin('attendance as a', function () {
        this.on('a.event_id', '=', 'ep.event_id').andOn(
          'a.participant_id',
          '=',
          'ep.participant_id',
        );
      })
      .leftJoin('stations as s', 's.id', 'a.station_id')
      .leftJoin('users as u', 'u.id', 'a.recorded_by')
      .where('ep.event_id', eventId);
    if (status === 'present') query.where('a.status', 'present');
    if (status === 'voided') query.where('a.status', 'voided');
    if (recordedOnly) query.whereNotNull('a.id');
    if (status === 'absent') query.where((q) => q.whereNull('a.id').orWhere('a.status', 'voided'));
    const rows = await query
      .select(
        'p.employee_id',
        'p.first_name',
        'p.middle_name',
        'p.last_name',
        'd.name as department',
        'a.status',
        'a.checked_in_at',
        'a.method',
        's.name as station',
        'u.name as recorded_by',
        'ep.group_name',
      )
      .orderBy('p.last_name');
    const headers = [
      'Employee ID',
      'First name',
      'Middle name',
      'Last name',
      'Department',
      'Status',
      'Check-in (Asia/Manila)',
      'Method',
      'Station',
      'Recorded by',
      'Group',
    ];
    const lines = rows.map((r) =>
      [
        r.employee_id,
        r.first_name,
        r.middle_name,
        r.last_name,
        r.department,
        r.status === 'present' ? 'Present' : r.status === 'voided' ? 'Voided' : 'Absent',
        r.checked_in_at
          ? new Intl.DateTimeFormat('en-PH', {
              timeZone: 'Asia/Manila',
              dateStyle: 'short',
              timeStyle: 'medium',
            }).format(r.checked_in_at)
          : '',
        r.method,
        r.station,
        r.recorded_by,
        r.group_name,
      ]
        .map(csvCell)
        .join(','),
    );
    res
      .type('text/csv')
      .attachment(`attendance-${eventId}-${status}.csv`)
      .send('\uFEFF' + [headers.map(csvCell).join(','), ...lines].join('\r\n'));
  });
  router.get('/:eventId/:participantId/history', async (req, res) => {
    const eventId = z.uuid().parse(req.params.eventId),
      participantId = z.uuid().parse(req.params.participantId);
    const record = await db('attendance')
      .where({ event_id: eventId, participant_id: participantId })
      .select('id', 'status', 'version', 'checked_in_at as checkedInAt')
      .first();
    const items = await db('audit_logs as a')
      .leftJoin('users as u', 'u.id', 'a.actor_id')
      .where({
        'a.event_id': eventId,
        'a.entity_type': 'participant',
        'a.entity_id': participantId,
      })
      .whereIn('a.action', [
        'attendance.checked-in',
        'attendance.corrected',
        'attendance.credentials-rotated',
      ])
      .select(
        'a.id',
        'a.action',
        'a.reason',
        'a.details',
        'a.created_at as createdAt',
        'u.name as actor',
      )
      .orderBy('a.created_at', 'desc');
    res.json({ record: record ?? null, items });
  });
  router.post('/:eventId/:participantId/correction', async (req, res) => {
    const eventId = z.uuid().parse(req.params.eventId),
      participantId = z.uuid().parse(req.params.participantId),
      input = z
        .object({
          status: z.enum(['present', 'voided']),
          reason: z.string().trim().min(5).max(1000),
          version: z.number().int().positive(),
        })
        .parse(req.body);
    await correctAttendance(
      db,
      req.user!.id,
      eventId,
      participantId,
      input.status,
      input.reason,
      input.version,
    );
    notify(eventId, 'attendance:updated');
    res.status(204).end();
  });
  return router;
}
