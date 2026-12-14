import express from 'express';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { existsSync } from 'node:fs';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import pg from 'pg';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { pinoHttp } from 'pino-http';
import pino from 'pino';
import { z } from 'zod';
import type { Knex } from 'knex';
import { root, type Env } from './config/env.js';
import { authService } from './modules/auth/service.js';
import { authRoutes } from './modules/auth/routes.js';
import { csrfProtection, requireRoles, requireUser } from './middleware/security.js';
import { errorHandler, HttpError } from './middleware/errors.js';
import { eventRepository, publicEvent } from './modules/events/repository.js';
import { getOverview } from './modules/events/service.js';
import { participantRoutes } from './modules/participants/routes.js';
import { attachSockets } from './sockets/index.js';
import { eventRoutes } from './modules/events/routes.js';
import { attendanceRoutes, publicAttendanceRoutes } from './modules/attendance/routes.js';
import { prizeRoutes } from './modules/prizes/routes.js';
import { prizesRepository } from './modules/prizes/repository.js';
import { raffleService } from './modules/raffle/service.js';
import { raffleRoutes } from './modules/raffle/routes.js';
import { raffleRepository } from './modules/raffle/repository.js';
import { startRevealWorker } from './modules/raffle/worker.js';
import { attendanceRepository } from './modules/attendance/repository.js';
import { namePickerService } from './modules/name-picker/service.js';
import { namePickerRoutes } from './modules/name-picker/routes.js';
import { bingoService } from './modules/bingo/service.js';
import { bingoRoutes } from './modules/bingo/routes.js';
import { judgingService } from './modules/judging/service.js';
import { judgingRoutes, publicJudgingRoutes } from './modules/judging/routes.js';
import { audienceVotingService } from './modules/audience-voting/service.js';
import {
  audienceVotingRoutes,
  publicAudienceVotingRoutes,
} from './modules/audience-voting/routes.js';

import { questionGameService } from './modules/question-game/service.js';
import { questionGameRoutes } from './modules/question-game/routes.js';

export function createApplication(env: Env, db: Knex) {
  const app = express();
  const server = createServer(app);
  const logger = pino({
    level: env.NODE_ENV === 'test' ? 'silent' : 'info',
    redact: [
      'req.headers.cookie',
      'req.headers.authorization',
      'req.headers["x-csrf-token"]',
      'req.query',
      'req.url',
      'res.headers["set-cookie"]',
    ],
  });
  const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 5 });
  const PgStore = connectPgSimple(session);
  const store = new PgStore({
    pool,
    tableName: 'sessions',
    createTableIfMissing: false,
    pruneSessionInterval: 900,
    errorLog: (error) => logger.error({ err: error }, 'Session storage error'),
  });
  const sessionMiddleware = session({
    name: 'wheel.sid',
    secret: env.SESSION_SECRET,
    store,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: env.COOKIE_SECURE,
      sameSite: 'lax',
      maxAge: 8 * 60 * 60 * 1000,
      path: '/',
    },
  });
  const auth = authService(db);
  const raffle = raffleService(db, notify);
  const namePicker = namePickerService(db);
  const bingo = bingoService(db);
  const questionGame = questionGameService(db);
  const judging = judgingService(db);
  const audienceVoting = audienceVotingService(db);
  app.disable('x-powered-by');
  if (env.TRUST_PROXY) app.set('trust proxy', 1);
  app.use(pinoHttp({ logger }));
  app.use(
    helmet({
      strictTransportSecurity: env.COOKIE_SECURE ? undefined : false,
      contentSecurityPolicy: {
        directives: {
          'connect-src': ["'self'", env.APP_ORIGIN, env.APP_ORIGIN.replace(/^http/, 'ws')],
          'img-src': ["'self'", 'data:'],
          'font-src': ["'self'"],
        },
      },
    }),
  );
  app.use('/api/participants/import', express.json({ limit: '2mb' }));
  app.use('/api/name-picker', express.json({ limit: '256kb' }));
  app.use(express.json({ limit: '32kb' }));
  app.get('/api/health', async (_req, res) => {
    try {
      await db.raw('select 1');
      res.json({ status: 'ok', database: 'connected' });
    } catch {
      res.status(503).json({ status: 'unavailable', database: 'disconnected' });
    }
  });
  app.use(
    '/api',
    (_req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      next();
    },
    sessionMiddleware,
    (req, _res, next) => {
      req.body ??= {};
      next();
    },
    csrfProtection(env.APP_ORIGIN),
  );
  app.use(
    '/api/auth',
    authRoutes(auth, env.COOKIE_SECURE, (sid) => {
      io.in(`session:${sid}`).disconnectSockets(true);
    }),
  );
  app.get(
    '/api/public/events/:code',
    rateLimit({ windowMs: 60000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false }),
    async (req, res) => {
      const code = z.string().min(1).max(100).parse(req.params.code);
      const event = await eventRepository(db).byCode(code);
      if (!event) throw new HttpError(404, 'This event is unavailable.');
      res.json({ event: publicEvent(event) });
    },
  );
  app.get('/api/public/events/:code/logo', async (req, res) => {
    const code = z.string().max(80).parse(req.params.code);
    const event = await eventRepository(db).byCode(code);
    if (!event?.logo_data) throw new HttpError(404, 'Logo not found.');
    res.type('image/png').send(event.logo_data);
  });
  app.use('/api/public/attendance', publicAttendanceRoutes(db, notify));
  app.get('/api/public/events/:code/departments', async (req, res) => {
    const event = await eventRepository(db).byCode(
      z.string().min(1).max(80).parse(req.params.code),
    );
    if (!event || !event.registration_open || !event.self_service_enabled)
      throw new HttpError(404, 'Self-registration is unavailable.');
    res.json({ items: await attendanceRepository(db).departments() });
  });
  app.get('/api/public/events/:code/prizes/:id/image', async (req, res) => {
    const event = await eventRepository(db).byCode(
        z.string().min(1).max(80).parse(req.params.code),
      ),
      prize = await prizesRepository(db).get(z.uuid().parse(req.params.id));
    if (!event || !prize?.image_data || prize.event_id !== event.id || prize.status !== 'active')
      throw new HttpError(404, 'Prize image not found.');
    res.type('image/png').send(prize.image_data);
  });
  app.get(
    '/api/public/events/:code/raffle',
    rateLimit({
      windowMs: 60000,
      limit: 360,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: 'Display updates are temporarily rate limited. Reconnecting shortly.' },
    }),
    async (req, res) => {
      const event = await eventRepository(db).byCode(
        z.string().min(1).max(80).parse(req.params.code),
      );
      if (!event) throw new HttpError(404, 'This event is unavailable.');
      res.json(await raffle.publicState(event.id));
    },
  );
  app.get('/api/public/raffle/draws/:id/image', async (req, res) => {
    const draw = await raffleRepository(db).get(z.uuid().parse(req.params.id));
    if (
      !draw?.prize_image_data ||
      !(await db('events').where({ id: draw.event_id, status: 'active' }).first())
    )
      throw new HttpError(404, 'Draw image not found.');
    res.type('image/png').send(draw.prize_image_data);
  });
  app.use('/api/prizes', requireUser(auth), prizeRoutes(db, notify));
  app.use('/api/raffle', requireUser(auth), raffleRoutes(raffle));
  app.use('/api/name-picker', requireUser(auth), namePickerRoutes(namePicker));
  app.use('/api/question-game', requireUser(auth), questionGameRoutes(questionGame));
  app.get('/api/public/events/:code/question-game', async (req, res) => {
    const event = await eventRepository(db).byCode(
      z.string().min(1).max(80).parse(req.params.code),
    );
    if (!event) throw new HttpError(404, 'This event is unavailable.');
    res.json(await questionGame.publicState(event.id));
  });
  app.use('/api/bingo', requireUser(auth), bingoRoutes(bingo));
  app.use('/api/judging', requireUser(auth), judgingRoutes(judging));
  app.use('/api/public/judging', publicJudgingRoutes(judging));
  app.use('/api/audience-voting', requireUser(auth), audienceVotingRoutes(audienceVoting));
  app.use('/api/public/audience-voting', publicAudienceVotingRoutes(audienceVoting));
  app.get('/api/public/events/:code/bingo', async (req, res) => {
    const event = await eventRepository(db).byCode(
      z.string().min(1).max(80).parse(req.params.code),
    );
    if (!event) throw new HttpError(404, 'This event is unavailable.');
    res.json(await bingo.state(event.id, true));
  });
  app.get('/api/public/events/:code/name-picker', async (req, res) => {
    const event = await eventRepository(db).byCode(
      z.string().min(1).max(80).parse(req.params.code),
    );
    if (!event) throw new HttpError(404, 'This event is unavailable.');
    res.json(await namePicker.publicState(event.id));
  });
  app.use('/api/admin', requireUser(auth), requireRoles('admin'));
  app.get('/api/admin/overview', async (_req, res) => {
    res.json(await getOverview(db));
  });
  app.get('/api/admin/prizes', async (req, res) => {
    const eventId = z.uuid().parse(req.query.eventId);
    const items = await db('prizes as p')
      .where('p.event_id', eventId)
      .select(
        'p.id',
        'p.name',
        'p.description',
        'p.category',
        'p.quantity',
        'p.status',
        'p.draw_order as drawOrder',
        db.raw(
          "(select count(*)::integer from raffle_winners w join raffle_draws d on d.id = w.draw_id where d.prize_id = p.id and w.status <> 'redrawn') as awarded",
        ),
      )
      .orderBy('p.draw_order');
    res.json({ items });
  });
  app.use('/api/events', requireUser(auth), eventRoutes(db, notify));
  app.get('/api/departments', requireUser(auth), async (_req, res) => {
    res.json({ items: await db('departments').select('id', 'name').orderBy('name') });
  });
  app.use('/api/attendance', requireUser(auth), attendanceRoutes(db, notify));
  app.use(
    '/api/participants',
    requireUser(auth),
    requireRoles('admin', 'registration_staff'),
    participantRoutes(db, notify),
  );
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'API endpoint not found.')));
  if (env.NODE_ENV === 'production') {
    const client = path.join(root, 'apps/client/dist');
    if (!existsSync(path.join(client, 'index.html')))
      throw new Error('Frontend build is missing. Run npm run build.');
    app.use(express.static(client, { index: false }));
    app.get('/{*path}', (_req, res) => {
      res.sendFile(path.join(client, 'index.html'));
    });
  }
  app.use(errorHandler);
  const io = attachSockets(server, sessionMiddleware, db, auth, env.APP_ORIGIN, async (eventId) => {
    const state = await raffle.publicState(eventId);
    return state.draw
      ? {
          phase: state.draw.winner?.status === 'claimed' ? 'claimed' : state.draw.status,
          raffle: state,
        }
      : null;
  });
  const stopRevealWorker = startRevealWorker(db, raffle, (error) =>
    logger.error({ err: error }, 'Draw reveal reconciliation failed'),
  );
  function notify(eventId: string, topic = 'attendance:stats') {
    // No identities in socket payloads. Authorized clients refetch after commit.
    if (topic === 'attendance:joined') {
      io.to(`event:${eventId}:public`).emit(topic, { id: randomUUID() });
      return;
    }
    if (topic === 'event:updated') io.emit(topic);
    else io.to(`event:${eventId}:staff`).to(`event:${eventId}:public`).emit(topic);
    io.to(`event:${eventId}:staff`).emit('raffle:pool-updated');
  }
  async function close() {
    await stopRevealWorker();
    await new Promise<void>((resolve) => io.close(() => resolve()));
    store.close();
    await pool.end();
  }
  return { app, server, io, close, logger };
}
