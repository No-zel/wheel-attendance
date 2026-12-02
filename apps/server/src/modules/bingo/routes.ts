import { Router } from 'express';
import { z } from 'zod';
import { bingoCommandSchema } from '@wheel/shared';
import { requireRoles } from '../../middleware/security.js';
import type { bingoService } from './service.js';

export function bingoRoutes(bingo: ReturnType<typeof bingoService>) {
  const router = Router();
  router.use(requireRoles('admin'));
  router.get('/:eventId', async (req, res) =>
    res.json(await bingo.state(z.uuid().parse(req.params.eventId))),
  );
  router.post('/:eventId', async (req, res) =>
    res.json(
      await bingo.execute(
        z.uuid().parse(req.params.eventId),
        req.user!.id,
        bingoCommandSchema.parse(req.body),
      ),
    ),
  );
  return router;
}
