import type { Knex } from 'knex';
import { setInterval, clearInterval } from 'node:timers';
import { raffleRepository } from './repository.js';
import type { raffleService } from './service.js';
export function startRevealWorker(
  db: Knex,
  raffle: ReturnType<typeof raffleService>,
  onError: (error: unknown) => void,
) {
  let pending: Promise<void> | null = null,
    stopped = false;
  const run = () => {
    if (pending || stopped) return;
    pending = (async () => {
      for (const eventId of new Set((await raffleRepository(db).due()).map((d) => d.event_id)))
        await raffle.revealDue(eventId);
    })()
      .catch(onError)
      .finally(() => {
        pending = null;
      });
  };
  const timer = setInterval(run, 500);
  timer.unref();
  run();
  return async () => {
    stopped = true;
    clearInterval(timer);
    await pending;
  };
}
