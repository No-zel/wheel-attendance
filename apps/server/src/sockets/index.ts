import { Server } from 'socket.io';
import type { Server as HttpServer, IncomingMessage } from 'node:http';
import type { RequestHandler } from 'express';
import type { Session, SessionData } from 'express-session';
import type { Knex } from 'knex';
import { z } from 'zod';
import { eventRepository, publicEvent } from '../modules/events/repository.js';
import type { authService } from '../modules/auth/service.js';

export function attachSockets(
  server: HttpServer,
  session: RequestHandler,
  db: Knex,
  auth: ReturnType<typeof authService>,
  origin: string,
  drawState?: (eventId: string) => Promise<unknown>,
) {
  const io = new Server(server, {
    serveClient: false,
    maxHttpBufferSize: 16384,
    allowRequest: (req, done) => done(null, !req.headers.origin || req.headers.origin === origin),
  });
  io.engine.use(session);
  io.on('connection', (socket) => {
    socket.on('event:subscribe', async (input: unknown, ack: unknown) => {
      if (typeof ack !== 'function') return;
      const parsed = z
        .object({ code: z.string().min(1).max(100), audience: z.enum(['public', 'staff']) })
        .safeParse(input);
      if (!parsed.success) {
        ack({ error: 'Invalid subscription.' });
        return;
      }
      try {
        const event = await eventRepository(db).byCode(parsed.data.code);
        if (!event) {
          ack({ error: 'Event unavailable.' });
          return;
        }
        const request = socket.request as IncomingMessage & {
          session: Session & Partial<SessionData>;
        };
        // Reload on every subscription; logout/expiry must revoke an existing transport.
        if (parsed.data.audience === 'staff') {
          const validSession = await new Promise<boolean>((resolve) =>
            request.session.reload((e) => resolve(!e)),
          );
          const user =
            validSession && request.session.userId
              ? await auth.current(request.session.userId)
              : null;
          if (!user) {
            ack({ error: 'Authentication required.' });
            return;
          }
          await socket.join(`session:${request.session.id}`);
          await socket.join(`event:${event.id}:staff`);
        } else {
          await socket.join(`event:${event.id}:public`);
          socket.emit(
            'display:state',
            (await drawState?.(event.id)) ?? { phase: 'waiting', event: publicEvent(event) },
          );
        }
        ack({ ok: true });
      } catch {
        ack({ error: 'Unable to synchronize. Please retry.' });
      }
    });
  });
  return io;
}
