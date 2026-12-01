import { Router } from 'express';
import type { Knex } from 'knex';
import { z } from 'zod';
import sharp from 'sharp';
import { eventInputSchema } from '@wheel/shared';
import { requireRoles } from '../../middleware/security.js';
import { HttpError } from '../../middleware/errors.js';
import { upload } from '../../utils/uploads.js';
import { audit } from '../../utils/audit.js';
import { eventRepository, eventSummary } from './repository.js';
import {
  saveEvent,
  changeEventStatus,
  lockEvent,
  assertEditable,
  assertNoDraw,
} from './management.js';
export type Notify = (eventId: string, topic?: string) => void;
export function eventRoutes(db: Knex, notify: Notify) {
  const router = Router();
  router.get('/', async (_req, res) => {
    res.json({ items: (await eventRepository(db).list()).map(eventSummary) });
  });
  router.get('/:id/logo', async (req, res) => {
    const id = z.uuid().parse(req.params.id),
      event = await db('events').where({ id }).select('logo_data').first();
    if (!event?.logo_data) throw new HttpError(404, 'Logo not found.');
    res.type('image/png').send(event.logo_data);
  });
  router.use(requireRoles('admin'));
  router.post('/', async (req, res) => {
    const event = await saveEvent(db, req.user!.id, eventInputSchema.parse(req.body));
    notify(event.id, 'event:updated');
    res.status(201).json({ event });
  });
  router.put('/:id', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const version = z.number().int().positive().parse(req.body.version);
    const event = await saveEvent(db, req.user!.id, eventInputSchema.parse(req.body), id, version);
    notify(id, 'event:updated');
    res.json({ event });
  });
  router.post('/:id/status', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { status } = z.object({ status: z.enum(['active', 'archived']) }).parse(req.body);
    const event = await changeEventStatus(db, req.user!.id, id, status);
    notify(id, 'event:updated');
    res.json({ event });
  });
  router.post('/:id/logo', upload.single('file'), async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    if (!req.file) throw new HttpError(400, 'Select a PNG or JPEG logo.');
    let data: Buffer;
    try {
      const image = sharp(req.file.buffer, { limitInputPixels: 16000000, animated: false });
      const meta = await image.metadata();
      if (!['png', 'jpeg'].includes(meta.format ?? '')) throw new Error('format');
      data = await image
        .rotate()
        .resize(512, 512, { fit: 'inside', withoutEnlargement: true })
        .png()
        .toBuffer();
    } catch {
      throw new HttpError(
        400,
        'Logo must be a valid PNG or JPEG, no larger than 2 MB and 16 megapixels.',
      );
    }
    await db.transaction(async (tx) => {
      const event = await lockEvent(tx, id);
      assertEditable(event);
      await assertNoDraw(tx, id);
      await tx('events')
        .where({ id })
        .update({ logo_data: data, version: tx.raw('version + 1'), updated_at: tx.fn.now() });
      await audit(tx, req.user!.id, id, 'event.logo-updated', 'event', id);
    });
    notify(id, 'event:updated');
    res.status(204).end();
  });
  router.delete('/:id/logo', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    await db.transaction(async (tx) => {
      assertEditable(await lockEvent(tx, id));
      await assertNoDraw(tx, id);
      await tx('events')
        .where({ id })
        .update({ logo_data: null, version: tx.raw('version + 1'), updated_at: tx.fn.now() });
      await audit(tx, req.user!.id, id, 'event.logo-removed', 'event', id);
    });
    notify(id, 'event:updated');
    res.status(204).end();
  });
  return router;
}
