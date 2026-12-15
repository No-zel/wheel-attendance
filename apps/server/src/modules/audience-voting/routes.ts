import { Router } from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { audienceCommandSchema, audienceNameSearchSchema, audienceVoteSchema } from '@wheel/shared';
import { requireRoles } from '../../middleware/security.js';
import type { audienceVotingService } from './service.js';
declare module 'express-session' {
  interface SessionData {
    audienceVoteReceipt?: string;
  }
}
type Service = ReturnType<typeof audienceVotingService>;
const codeSchema = z.string().min(1).max(80);
export function audienceVotingRoutes(service: Service) {
  const router = Router();
  router.post('/:eventId/nominee-candidates', requireRoles('admin'), async (req, res) => {
    res.json(
      await service.candidates(
        z.uuid().parse(req.params.eventId),
        audienceNameSearchSchema.parse(req.body.name),
      ),
    );
  });
  router.post('/:eventId', requireRoles('admin'), async (req, res) => {
    await service.command(
      z.uuid().parse(req.params.eventId),
      req.user!.id,
      audienceCommandSchema.parse(req.body),
    );
    res.json({ ok: true });
  });
  return router;
}
export function publicAudienceVotingRoutes(service: Service) {
  const router = Router();
  router.get('/', async (req, res) =>
    res.json(await service.phone(undefined, req.session.audienceVoteReceipt)),
  );
  router.get('/:code', async (req, res) =>
    res.json(
      await service.phone(codeSchema.parse(req.params.code), req.session.audienceVoteReceipt),
    ),
  );
  router.post('/:code/employees', rateLimit({ windowMs: 60000, limit: 300 }), async (req, res) => {
    res.json(
      await service.employees(
        codeSchema.parse(req.params.code),
        audienceNameSearchSchema.parse(req.body.name),
      ),
    );
  });
  router.post(
    '/:code/check-voter',
    rateLimit({ windowMs: 60000, limit: 120 }),
    async (req, res) => {
      const { employeeName } = audienceVoteSchema.pick({ employeeName: true }).parse(req.body);
      await service.checkVoter(codeSchema.parse(req.params.code), employeeName);
      res.json({ ok: true });
    },
  );
  router.get('/:code/nominees/:ordinal/photo', async (req, res) => {
    const ordinal = z
      .string()
      .regex(/^\d{1,2}$/)
      .transform(Number)
      .pipe(z.number().int().min(0).max(49));
    const image = await service.photo(
      codeSchema.parse(req.params.code),
      ordinal.parse(req.params.ordinal),
    );
    res.set('Cache-Control', 'no-store').type('image/png').send(image);
  });
  router.post('/:code/vote', rateLimit({ windowMs: 60000, limit: 120 }), async (req, res) => {
    req.session.audienceVoteReceipt = await service.vote(
      codeSchema.parse(req.params.code),
      audienceVoteSchema.parse(req.body),
    );
    await new Promise<void>((resolve, reject) =>
      req.session.save((error) => (error ? reject(error) : resolve())),
    );
    res.json({ ok: true });
  });
  return router;
}
