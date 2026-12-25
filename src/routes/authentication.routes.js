import { SecurityEventRepository } from '../database/repositories/securityEvent.repository.js';
import { cookieName, cookieOptions, requireAuth, requireRole, resolveUser } from '../middleware/authorization.js';
import { Router } from 'express';
import { requestOrigin } from '../middleware/requestOrigin.js';
import { createAuthenticationRateLimit } from '../middleware/authenticationRateLimit.js';
import { createAuthenticationController } from '../controllers/authentication.controller.js';

export function createAuthenticationRouter({ authenticationService, challengeService, rateLimitOptions }) {
  const router = Router();
  const controller = createAuthenticationController({ authenticationService, challengeService });

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!req.is('application/json')) {
      return res.status(415).json({
        success: false,
        error: {
          code: 'JSON_REQUIRED',
          message: 'Giriş isteği JSON biçiminde gönderilmelidir.',
        },
      });
    }
    return next();
  });
  router.use(requestOrigin);
  router.post('/options', createAuthenticationRateLimit(rateLimitOptions), controller.options);
  // Başarılı girişler bu sayaçtan düşülür, yalnızca başarısız doğrulamalar birikir.
  router.post('/verify', createAuthenticationRateLimit({
    limit: 10,
    skipSuccessfulRequests: true,
  }), controller.verify);

  return router;
}

export function createSessionRouter(database) {
  const router = Router();
  const events = new SecurityEventRepository(database);
  const profile = database.prepare(`
    SELECT display_name AS displayName, COALESCE(specialty, 'Genel Tıp') AS specialty
    FROM users WHERE id = ?
  `);
  router.use(resolveUser(database));
  router.get('/security-events', requireAuth, (req, res) => {
    const history = events.findSecurityEventsByUserId(req.session.authenticatedUserId);
    res.json({ events: history.map(({ eventType, createdAt }) => ({ eventType, createdAt })) });
  });
  router.get('/session', (req, res) => {
    res.json({ success: true, authenticated: Boolean(req.user) });
  });
  router.get('/profile', requireAuth, (req, res) => {
    const { displayName, specialty } = profile.get(req.session.authenticatedUserId);
    const user = { ...req.user, displayName };
    if (user.role === 'doctor') user.specialty = specialty;
    res.json({ success: true, user, csrfToken: req.session.logoutToken });
  });
  for (const role of ['patient', 'doctor']) {
    router.get('/' + role, requireAuth, requireRole(role), (req, res) => {
      res.json({ success: true, role });
    });
  }
  router.post('/logout', requireAuth, requestOrigin, (req, res, next) => {
    if (!req.session.logoutToken || req.get('x-csrf-token') !== req.session.logoutToken) {
      return res.status(403).json({ success: false });
    }
    const userId = req.session.authenticatedUserId;
    return req.session.destroy((error) => {
      if (error) return next(error);
      try {
        events.createSecurityEvent({ userId, eventType: 'LOGOUT', success: true });
      } catch {
        // Olay yazılamasa da oturum kapanmıştır, kullanıcı çıkışı tamamlayabilmelidir.
        console.error('Çıkış olayı kaydedilemedi.');
      }
      return res.clearCookie(cookieName, cookieOptions).sendStatus(204);
    });
  });
  return router;
}
