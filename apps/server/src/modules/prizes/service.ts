import type { Knex } from 'knex';
import type { PrizeInput } from '@wheel/shared';
import { HttpError } from '../../middleware/errors.js';
import { audit } from '../../utils/audit.js';
import { assertEditable, assertNoDraw, lockEvent } from '../events/management.js';
import { prizesRepository, prizeSummary } from './repository.js';
export async function savePrize(
  db: Knex,
  actor: string,
  eventId: string,
  input: PrizeInput,
  id?: string,
  version?: number,
) {
  return db.transaction(async (tx) => {
    assertEditable(await lockEvent(tx, eventId));
    await assertNoDraw(tx, eventId);
    const repo = prizesRepository(tx);
    if (id) {
      const existing = await repo.lock(tx, id, eventId);
      if (!existing) throw new HttpError(404, 'Prize not found in this event.');
      if (existing.version !== version)
        throw new HttpError(409, 'The prize changed. Reload before saving.');
      if (input.quantity < existing.awarded_quantity)
        throw new HttpError(409, 'Quantity cannot be less than reserved or awarded units.');
    }
    const prize = await repo.save(tx, eventId, input, id);
    await audit(
      tx,
      actor,
      eventId,
      id ? 'prize.updated' : 'prize.created',
      'prize',
      prize.id,
      input,
    );
    return prizeSummary(prize);
  });
}
export async function savePrizeImage(
  db: Knex,
  actor: string,
  eventId: string,
  id: string,
  image: Buffer | null,
) {
  await db.transaction(async (tx) => {
    assertEditable(await lockEvent(tx, eventId));
    await assertNoDraw(tx, eventId);
    const repo = prizesRepository(tx);
    if (!(await repo.lock(tx, id, eventId)))
      throw new HttpError(404, 'Prize not found in this event.');
    await repo.image(tx, id, image);
    await audit(
      tx,
      actor,
      eventId,
      image ? 'prize.image-updated' : 'prize.image-removed',
      'prize',
      id,
    );
  });
}
