import { Router } from 'express';
import type { Knex } from 'knex';
import { z } from 'zod';
import { participantInputSchema } from '@wheel/shared';
import { requireRoles } from '../../middleware/security.js';
import { HttpError } from '../../middleware/errors.js';
import { upload } from '../../utils/uploads.js';
import type { Notify } from '../events/routes.js';
import {
  createParticipant,
  updateParticipant,
  assignParticipant,
  removeAssignment,
} from './service.js';
import { parseImport, previewImport, commitImport } from './imports.js';
import { issueCredentials } from '../attendance/service.js';
const querySchema = z.object({
  eventId: z.uuid(),
  search: z.string().max(100).default(''),
  department: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  attendance: z.enum(['all', 'present', 'absent']).default('all'),
});
export function participantRoutes(db: Knex, notify: Notify) {
  const router = Router();
  router.get('/', async (req, res) => {
    const input = querySchema.parse(req.query);
    const base = db('event_participants as ep')
      .join('participants as p', 'p.id', 'ep.participant_id')
      .leftJoin('departments as d', 'd.id', 'p.department_id')
      .leftJoin('attendance as a', function () {
        this.on('a.event_id', '=', 'ep.event_id').andOn(
          'a.participant_id',
          '=',
          'ep.participant_id',
        );
      })
      .where('ep.event_id', input.eventId);
    if (input.search)
      base.whereRaw("concat_ws(' ',p.employee_id,p.first_name,p.last_name) ILIKE ? ESCAPE '\\'", [
        `%${input.search.replace(/[\\%_]/g, '\\$&')}%`,
      ]);
    if (input.department) base.where('d.name', input.department);
    if (input.attendance === 'present') base.where('a.status', 'present');
    if (input.attendance === 'absent')
      base.where((q) => q.whereNull('a.id').orWhere('a.status', 'voided'));
    const count = await base.clone().count<{ count: string }[]>('* as count').first();
    const items = await base
      .select(
        'p.id',
        'p.employee_id as employeeId',
        'p.first_name as firstName',
        'p.middle_name as middleName',
        'p.last_name as lastName',
        'd.name as department',
        'p.position',
        'p.status',
        'p.department_id as departmentId',
        'p.version',
        db.raw("coalesce(a.status = 'present', false) as present"),
      )
      .orderBy(['p.last_name', 'p.first_name', 'p.id'])
      .limit(25)
      .offset((input.page - 1) * 25);
    res.json({ items, total: Number(count?.count ?? 0), page: input.page, pageSize: 25 });
  });
  router.use(requireRoles('admin'));
  router.get('/unassigned', async (req, res) => {
    const { eventId, search } = z
      .object({ eventId: z.uuid(), search: z.string().trim().min(1).max(100) })
      .parse(req.query);
    const items = await db('participants as p')
      .leftJoin('departments as d', 'd.id', 'p.department_id')
      .whereNotExists(
        db('event_participants as ep')
          .select('ep.participant_id')
          .whereRaw('ep.participant_id = p.id')
          .where('ep.event_id', eventId),
      )
      .whereRaw("concat_ws(' ',p.employee_id,p.first_name,p.last_name) ILIKE ? ESCAPE '\\'", [
        `%${search.replace(/[\\%_]/g, '\\$&')}%`,
      ])
      .select(
        'p.id',
        'p.employee_id as employeeId',
        'p.first_name as firstName',
        'p.last_name as lastName',
        'd.name as department',
      )
      .orderBy('p.last_name')
      .limit(25);
    res.json({ items });
  });
  router.post('/', async (req, res) => {
    const eventId = z.uuid().parse(req.body.eventId);
    const id = await createParticipant(
      db,
      req.user!.id,
      eventId,
      participantInputSchema.parse(req.body),
    );
    notify(eventId);
    res.status(201).json({ id });
  });
  router.put('/:id', async (req, res) => {
    const id = z.uuid().parse(req.params.id),
      eventId = z.uuid().parse(req.body.eventId),
      version = z.number().int().positive().parse(req.body.version);
    await updateParticipant(
      db,
      req.user!.id,
      eventId,
      id,
      participantInputSchema.parse(req.body),
      version,
    );
    notify(eventId, 'event:updated');
    res.status(204).end();
  });
  router.post('/:id/assign', async (req, res) => {
    const id = z.uuid().parse(req.params.id),
      eventId = z.uuid().parse(req.body.eventId);
    await assignParticipant(db, req.user!.id, eventId, id);
    notify(eventId);
    res.status(204).end();
  });
  router.delete('/:id/assignment', async (req, res) => {
    const id = z.uuid().parse(req.params.id),
      eventId = z.uuid().parse(req.body.eventId);
    await removeAssignment(db, req.user!.id, eventId, id);
    notify(eventId);
    res.status(204).end();
  });
  router.post('/:id/credentials', async (req, res) => {
    const id = z.uuid().parse(req.params.id),
      eventId = z.uuid().parse(req.body.eventId);
    res.json(await issueCredentials(db, req.user!.id, eventId, id));
  });
  router.post('/import/file', upload.single('file'), async (req, res) => {
    if (!req.file) throw new HttpError(400, 'Select a CSV or XLSX file.');
    res.json(await parseImport(req.file.buffer, req.file.originalname));
  });
  const importSchema = z.object({ eventId: z.uuid(), rows: z.array(z.unknown()).min(1).max(2000) });
  router.post('/import/preview', async (req, res) => {
    const input = importSchema.parse(req.body);
    res.json(await previewImport(db, input.eventId, input.rows));
  });
  router.post('/import/commit', async (req, res) => {
    const input = importSchema.parse(req.body);
    const result = await commitImport(db, req.user!.id, input.eventId, input.rows);
    notify(input.eventId);
    res.status(201).json(result);
  });
  return router;
}
