import { Router } from 'express';
import { z } from 'zod';
import { requireRoles } from '../../middleware/security.js';
import { raffleSelectionSchema } from '@wheel/shared';
import type { raffleService } from './service.js';
export function raffleRoutes(raffle: ReturnType<typeof raffleService>) {
  const router = Router();
  router.use(requireRoles('admin', 'raffle_operator'));
  router.get('/:eventId/state', async (req, res) => {
    res.json(await raffle.state(z.uuid().parse(req.params.eventId)));
  });
  router.post('/:eventId/selection', async (req, res) => {
    const { prizeId } = raffleSelectionSchema.parse(req.body);
    res.json(await raffle.selectPrize(z.uuid().parse(req.params.eventId), req.user!.id, prizeId));
  });
  router.get('/:eventId/pool', async (req, res) => {
    res.json(
      await raffle.pool(z.uuid().parse(req.params.eventId), z.uuid().parse(req.query.prizeId)),
    );
  });
  router.get('/:eventId/history', async (req, res) => {
    res.json(
      await raffle.history(
        z.uuid().parse(req.params.eventId),
        z.coerce.number().int().min(1).max(100000).default(1).parse(req.query.page),
      ),
    );
  });
  router.get('/:eventId/draws/:id/snapshot', async (req, res) => {
    res.json(
      await raffle.snapshot(z.uuid().parse(req.params.eventId), z.uuid().parse(req.params.id)),
    );
  });
  router.post('/:eventId/draw', async (req, res) => {
    const eventId = z.uuid().parse(req.params.eventId),
      input = z.object({ prizeId: z.uuid(), requestId: z.uuid() }).parse(req.body);
    res.status(201).json(await raffle.draw(eventId, req.user!.id, input.prizeId, input.requestId));
  });
  router.post('/:eventId/draws/:id/redraw', async (req, res) => {
    const eventId = z.uuid().parse(req.params.eventId),
      id = z.uuid().parse(req.params.id),
      input = z
        .object({
          prizeId: z.uuid(),
          requestId: z.uuid(),
          reason: z.string().trim().min(5).max(1000),
        })
        .parse(req.body);
    res
      .status(201)
      .json(
        await raffle.requestRedraw(
          eventId,
          req.user!.id,
          input.prizeId,
          input.requestId,
          id,
          input.reason,
        ),
      );
  });
  router.post('/:eventId/draws/:id/confirm', async (req, res) => {
    res.json(
      await raffle.confirm(
        z.uuid().parse(req.params.eventId),
        z.uuid().parse(req.params.id),
        req.user!.id,
      ),
    );
  });
  router.post('/:eventId/draws/:id/claim', async (req, res) => {
    res.json(
      await raffle.claim(
        z.uuid().parse(req.params.eventId),
        z.uuid().parse(req.params.id),
        req.user!.id,
      ),
    );
  });
  return router;
}
