import { Router } from 'express';
import { z } from 'zod';
import { namePickerListSchema } from '@wheel/shared';
import { requireRoles } from '../../middleware/security.js';
import type { namePickerService } from './service.js';

export function namePickerRoutes(picker: ReturnType<typeof namePickerService>) {
  const router = Router();
  router.use(requireRoles('admin'));
  router.get('/:eventId', async (req, res) =>
    res.json(await picker.state(z.uuid().parse(req.params.eventId))),
  );
  router.put('/:eventId', async (req, res) =>
    res.json(
      await picker.save(
        z.uuid().parse(req.params.eventId),
        req.user!.id,
        namePickerListSchema.parse(req.body),
      ),
    ),
  );
  router.post('/:eventId/pick', async (req, res) => {
    const input = z
      .object({ requestId: z.uuid(), version: z.number().int().min(1) })
      .strict()
      .parse(req.body);
    res
      .status(201)
      .json(
        await picker.pick(
          z.uuid().parse(req.params.eventId),
          req.user!.id,
          input.requestId,
          input.version,
        ),
      );
  });
  return router;
}
