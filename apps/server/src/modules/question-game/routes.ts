import { Router } from 'express';
import { z } from 'zod';
import { questionGameCommandSchema, questionPresetCommandSchema } from '@wheel/shared';
import { requireRoles } from '../../middleware/security.js';
import type { questionGameService } from './service.js';
export function questionGameRoutes(game: ReturnType<typeof questionGameService>) {
  const router = Router();
  router.use(requireRoles('admin'));
  router.post('/:eventId/presets', async (req, res) =>
    res.json(
      await game.executePreset(
        z.uuid().parse(req.params.eventId),
        req.user!.id,
        questionPresetCommandSchema.parse(req.body),
      ),
    ),
  );
  router.get('/:eventId', async (req, res) =>
    res.json(await game.state(z.uuid().parse(req.params.eventId))),
  );
  router.post('/:eventId', async (req, res) =>
    res.json(
      await game.execute(
        z.uuid().parse(req.params.eventId),
        req.user!.id,
        questionGameCommandSchema.parse(req.body),
      ),
    ),
  );
  return router;
}
