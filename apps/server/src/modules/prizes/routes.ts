import { Router } from 'express';
import type { Knex } from 'knex';
import { z } from 'zod';
import { prizeInputSchema } from '@wheel/shared';
import { requireRoles } from '../../middleware/security.js';
import { HttpError } from '../../middleware/errors.js';
import { upload } from '../../utils/uploads.js';
import { sanitizeImage } from '../../utils/image.js';
import type { Notify } from '../events/routes.js';
import { prizesRepository, prizeSummary } from './repository.js';
import { savePrize, savePrizeImage } from './service.js';
export function prizeRoutes(db: Knex, notify: Notify) {
  const router = Router();
  router.use(requireRoles('admin', 'raffle_operator'));
  router.get('/', async (req, res) => {
    res.json({
      items: (await prizesRepository(db).list(z.uuid().parse(req.query.eventId))).map(prizeSummary),
    });
  });
  router.get('/:id/image', async (req, res) => {
    const prize = await prizesRepository(db).get(z.uuid().parse(req.params.id));
    if (!prize?.image_data) throw new HttpError(404, 'Prize image not found.');
    res.type('image/png').send(prize.image_data);
  });
  router.use(requireRoles('admin'));
  router.post('/', async (req, res) => {
    const eventId = z.uuid().parse(req.body.eventId),
      prize = await savePrize(db, req.user!.id, eventId, prizeInputSchema.parse(req.body));
    notify(eventId, 'prize:updated');
    res.status(201).json({ prize });
  });
  router.put('/:id', async (req, res) => {
    const eventId = z.uuid().parse(req.body.eventId),
      id = z.uuid().parse(req.params.id),
      version = z.number().int().positive().parse(req.body.version);
    const prize = await savePrize(
      db,
      req.user!.id,
      eventId,
      prizeInputSchema.parse(req.body),
      id,
      version,
    );
    notify(eventId, 'prize:updated');
    res.json({ prize });
  });
  // Removal is deactivation: historical prize references are never deleted.
  router.post('/:id/image', upload.single('file'), async (req, res) => {
    const id = z.uuid().parse(req.params.id),
      eventId = z.uuid().parse(req.query.eventId);
    if (!req.file) throw new HttpError(400, 'Select a prize image.');
    await savePrizeImage(db, req.user!.id, eventId, id, await sanitizeImage(req.file.buffer));
    notify(eventId, 'prize:updated');
    res.status(204).end();
  });
  router.delete('/:id/image', async (req, res) => {
    const id = z.uuid().parse(req.params.id),
      eventId = z.uuid().parse(req.body.eventId);
    await savePrizeImage(db, req.user!.id, eventId, id, null);
    notify(eventId, 'prize:updated');
    res.status(204).end();
  });
  return router;
}
