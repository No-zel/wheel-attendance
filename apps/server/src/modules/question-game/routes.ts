import { Router } from 'express';
import { z } from 'zod';
import {
  questionGameCommandSchema,
  questionPresetCommandSchema,
  questionPresetImportSchema,
} from '@wheel/shared';
import { requireRoles } from '../../middleware/security.js';
import { upload } from '../../utils/uploads.js';
import { parseQuestionCsv } from './imports.js';
import type { questionGameService } from './service.js';
export function questionGameRoutes(game: ReturnType<typeof questionGameService>) {
  const router = Router();
  router.use(requireRoles('admin'));
  const importMetadata = questionPresetImportSchema.pick({ requestId: true }).extend({
    version: z.string().regex(/^\d+$/).transform(Number).pipe(z.int().nonnegative()),
  });
  router.post('/:eventId/presets/import/preview', upload.single('file'), (req, res) => {
    z.uuid().parse(req.params.eventId);
    res.json({ questions: parseQuestionCsv(req.file) });
  });
  router.post('/:eventId/presets/import', upload.single('file'), async (req, res) => {
    const eventId = z.uuid().parse(req.params.eventId);
    const metadata = importMetadata.parse(req.query);
    res.json(
      await game.executePreset(eventId, req.user!.id, {
        ...metadata,
        type: 'import',
        questions: parseQuestionCsv(req.file),
      }),
    );
  });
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
