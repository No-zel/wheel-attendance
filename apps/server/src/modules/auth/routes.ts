import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { loginSchema } from '@wheel/shared';
import type { authService } from './service.js';
import { newCsrfToken, requireUser } from '../../middleware/security.js';
export function authRoutes(
  auth: ReturnType<typeof authService>,
  secure: boolean,
  onLogout: (sessionId: string) => void,
) {
  const router = Router();
  router.get('/csrf', (req, res) => {
    req.session.csrf ??= newCsrfToken();
    res.json({ csrfToken: req.session.csrf });
  });
  router.post(
    '/login',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 10,
      skipSuccessfulRequests: true,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: 'Too many sign-in attempts. Try again in 15 minutes.' },
    }),
    async (req, res) => {
      const input = loginSchema.parse(req.body);
      const user = await auth.login(input.email, input.password);
      await new Promise<void>((resolve, reject) =>
        req.session.regenerate((e) => (e ? reject(e) : resolve())),
      );
      req.session.userId = user.id;
      req.session.csrf = newCsrfToken();
      await new Promise<void>((resolve, reject) =>
        req.session.save((e) => (e ? reject(e) : resolve())),
      );
      res.json({ user, csrfToken: req.session.csrf });
    },
  );
  router.get('/me', requireUser(auth), (req, res) => {
    res.json({ user: req.user });
  });
  router.post('/logout', requireUser(auth), async (req, res) => {
    await auth.audit(req.user!.id, 'auth.logout');
    const sessionId = req.sessionID;
    await new Promise<void>((resolve, reject) =>
      req.session.destroy((e) => (e ? reject(e) : resolve())),
    );
    onLogout(sessionId);
    res.clearCookie('wheel.sid', { httpOnly: true, sameSite: 'lax', secure, path: '/' });
    res.status(204).end();
  });
  return router;
}
