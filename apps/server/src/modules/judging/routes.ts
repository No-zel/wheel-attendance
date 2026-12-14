import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { judgingBallotSchema, judgingSetupSchema } from '@wheel/shared';
import { requireRoles } from '../../middleware/security.js';
import type { JudgeAccess, judgingService } from './service.js';
declare module 'express-session' {
  interface SessionData {
    judging?: JudgeAccess;
  }
}
type Service = ReturnType<typeof judgingService>;
export function judgingRoutes(service: Service) {
  const router = Router();
  router.use(requireRoles('admin'));
  router.get('/:eventId', async (req, res) =>
    res.json(await service.state(z.uuid().parse(req.params.eventId))),
  );
  router.post('/:eventId', async (req, res) => {
    await service.create(
      z.uuid().parse(req.params.eventId),
      req.user!.id,
      judgingSetupSchema.parse(req.body),
    );
    res.status(201).json({ ok: true });
  });
  router.post('/:eventId/judges/:judgeId/invite', async (req, res) =>
    res.json(
      await service.invite(
        z.uuid().parse(req.params.eventId),
        z.uuid().parse(req.params.judgeId),
        req.user!.id,
      ),
    ),
  );
  router.post('/:eventId/reveal', async (req, res) => {
    await service.reveal(z.uuid().parse(req.params.eventId), req.user!.id, req.body);
    res.json({ ok: true });
  });
  router.post('/:eventId/:action', async (req, res) => {
    await service.transition(
      z.uuid().parse(req.params.eventId),
      req.user!.id,
      z.enum(['open', 'close', 'publish']).parse(req.params.action),
    );
    res.json({ ok: true });
  });
  return router;
}
export function publicJudgingRoutes(service: Service) {
  const router = Router();
  router.use(
    rateLimit({ windowMs: 60000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false }),
  );
  router.post('/exchange', rateLimit({ windowMs: 60000, limit: 20 }), async (req, res) => {
    const { token } = z
      .object({ token: z.string().regex(/^[a-f0-9]{64}$/) })
      .strict()
      .parse(req.body);
    req.session.judging = await service.exchange(token);
    await new Promise<void>((resolve, reject) =>
      req.session.save((err) => (err ? reject(err) : resolve())),
    );
    res.json({ ok: true });
  });
  router.get('/judge', async (req, res) => res.json(await service.judgeState(req.session.judging)));
  router.post('/score', async (req, res) => {
    await service.submit(req.session.judging, judgingBallotSchema.parse(req.body));
    res.json({ ok: true });
  });
  router.get('/display', async (_req, res) => res.json(await service.publicState()));
  router.get('/display/:code', async (req, res) =>
    res.json(await service.publicState(z.string().min(1).max(80).parse(req.params.code))),
  );
  return router;
}
