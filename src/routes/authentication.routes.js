import { SecurityEventRepository } from '../database/repositories/securityEvent.repository.js';
import { cookieName, cookieOptions, requireAuth, requireRole, resolveUser } from '../middleware/authorization.js';
import { Router } from 'express';
import { createPublicRateLimit } from '../middleware/publicRateLimit.js';
import { ProfileError, ProfileService } from '../services/profile.service.js';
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
  const profile = new ProfileService(database);
  const security = database.prepare(`
    SELECT last_login_at AS lastLoginAt, (SELECT count(*) FROM passkeys WHERE user_id = users.id) AS passkeys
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
    const { displayName, email, avatarColor, ...doctorFields } = profile.read(req.session.authenticatedUserId);
    const user = { ...req.user, displayName, email, avatarColor };
    if (user.role === 'doctor') Object.assign(user, doctorFields);
    res.json({ success: true, user, csrfToken: req.session.logoutToken });
  });
  for (const role of ['patient', 'doctor']) {
    router.get('/' + role, requireAuth, requireRole(role), (req, res) => {
      res.json({ success: true, role });
    });
  }
  function checkCsrf(req, res, next) {
    if (!req.session.logoutToken || req.get('x-csrf-token') !== req.session.logoutToken) {
      return res.status(403).json({ success: false });
    }
    return next();
  }
  // Oturum zaten kapanmıştır, olay yazılamasa da kullanıcı işlemi tamamlayabilmelidir.
  function record(userId, eventType, failure) {
    try {
      events.createSecurityEvent({ userId, eventType, success: true });
    } catch {
      console.error(failure);
    }
  }
  const write = [requireAuth, requestOrigin, checkCsrf];

  // Sınır, başka hesapların e-postalarını deneyerek bulmayı zorlaştırır.
  router.patch('/profile', write, createPublicRateLimit({ limit: 30, windowMs: 15 * 60 * 1000 }), (req, res, next) => {
    if (!req.is('application/json')) return res.sendStatus(415);
    try {
      return res.json(profile.update(req.session.authenticatedUserId, req.user.role, req.body));
    } catch (error) {
      if (error instanceof ProfileError) return res.status(error.status).json({ message: error.message });
      return next(error);
    }
  });

  // Yalnızca oturum sahibinin sayıları ve son giriş zamanı, güvenlik puanı veya yorumu yoktur.
  router.get('/security', requireAuth, (req, res) => {
    const userId = req.session.authenticatedUserId;
    res.json({ ...security.get(userId), otherSessions: req.sessionStore.findOthers(req.sessionID, userId).length });
  });
  router.get('/sessions', requireAuth, (req, res) => {
    res.json({ sessions: req.sessionStore.list(req.sessionID, req.session.authenticatedUserId) });
  });
  router.delete('/sessions', write, (req, res) => {
    const userId = req.session.authenticatedUserId;
    const closed = req.sessionStore.closeOthers(req.sessionID, userId);
    if (closed) record(userId, 'OTHER_SESSIONS_CLOSED', 'Oturum kapatma olayı kaydedilemedi.');
    res.json({ closed });
  });
  router.delete('/sessions/:id', write, (req, res) => {
    const userId = req.session.authenticatedUserId;
    const closed = req.sessionStore.closeOthers(req.sessionID, userId, (entry) => entry.publicId === req.params.id);
    if (!closed) return res.status(404).json({ message: 'Oturum bulunamadı veya zaten kapanmış.' });
    record(userId, 'SESSION_CLOSED', 'Oturum kapatma olayı kaydedilemedi.');
    return res.sendStatus(204);
  });
  router.post('/logout', write, (req, res, next) => {
    const userId = req.session.authenticatedUserId;
    return req.session.destroy((error) => {
      if (error) return next(error);
      record(userId, 'LOGOUT', 'Çıkış olayı kaydedilemedi.');
      return res.clearCookie(cookieName, cookieOptions).sendStatus(204);
    });
  });
  return router;
}
