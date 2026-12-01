import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import type { Role, User } from '@wheel/shared';
import type { authService } from '../modules/auth/service.js';
import { HttpError } from './errors.js';

declare module 'express-session' {
  interface SessionData {
    userId?: string;
    csrf?: string;
  }
}
declare module 'express-serve-static-core' {
  interface Request {
    user?: User;
  }
}
export const newCsrfToken = () => randomBytes(32).toString('hex');
export const csrfProtection =
  (origin: string): RequestHandler =>
  (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (req.headers.origin && req.headers.origin !== origin)
      return next(new HttpError(403, 'Request origin is not allowed.'));
    const token = req.headers['x-csrf-token'];
    const stored = req.session.csrf;
    if (
      typeof token !== 'string' ||
      !/^[a-f0-9]{64}$/.test(token) ||
      !stored ||
      !timingSafeEqual(Buffer.from(token), Buffer.from(stored))
    ) {
      return next(new HttpError(403, 'Your security token expired. Refresh and try again.'));
    }
    next();
  };
export const requireUser =
  (auth: ReturnType<typeof authService>): RequestHandler =>
  async (req, _res, next) => {
    const user = req.session.userId ? await auth.current(req.session.userId) : null;
    if (!user) throw new HttpError(401, 'Please sign in to continue.');
    req.user = user;
    next();
  };
export const requireRoles =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role))
      throw new HttpError(403, 'You do not have access to this action.');
    next();
  };
