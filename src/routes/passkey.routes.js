import { Router } from 'express';
import { requireAuth, resolveUser } from '../middleware/authorization.js';
import { requestOrigin } from '../middleware/requestOrigin.js';
import { createAuthenticationRateLimit } from '../middleware/authenticationRateLimit.js';
import { ManagementError, PasskeyService } from '../services/passkey.service.js';

export function createPasskeyRouter(database, challenges, verifier) {
  const router = Router();
  const service = new PasskeyService(database, challenges, verifier);
  router.use(resolveUser(database), requireAuth);
  router.get('/', (req, res) => {
    res.json({ passkeys: service.keys.findPasskeysByUserId(req.session.authenticatedUserId) });
  });

  router.use((req, res, next) => {
    const userId = req.session.authenticatedUserId;
    res.locals.context = {
      userId, username: req.user.username, handle: req.session.webAuthnUserId,
      sessionId: 'passkeys:' + req.sessionID, csrfToken: req.session.logoutToken,
      httpSessionId: req.sessionID, sessions: req.sessionStore,
    };
    res.once('finish', () => {
      if (res.statusCode < 400) return;
      try {
        service.record(userId, 'PASSKEY_FAILED');
      } catch {
        console.error('Başarısız anahtar işlemi kaydedilemedi.');
      }
    });
    next();
  });
  router.use(requestOrigin, createAuthenticationRateLimit({ limit: 60 }));
  router.use((req, res, next) => {
    if (!req.session.logoutToken || req.get('x-csrf-token') !== req.session.logoutToken) {
      return res.status(403).json({ message: 'Güvenlik kontrolü başarısız. Sayfayı yenileyin.' });
    }
    if (!req.is('application/json')) return res.sendStatus(415);
    return next();
  });
  router.param('id', (req, res, next, value) => {
    if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) return res.sendStatus(400);
    res.locals.id = Number(value);
    return next();
  });

  router.post('/reauth/options', async (req, res) => {
    res.json(await service.begin(res.locals.context, req.body));
  });
  router.post('/reauth/verify', async (req, res) => {
    res.json(await service.confirm(res.locals.context, req.body));
  });
  router.post('/register/options', async (req, res) => {
    res.json(await service.registrationOptions(res.locals.context, req.body));
  });
  router.post('/register/verify', async (req, res) => {
    await service.register(res.locals.context, req.body);
    res.status(201).json({ success: true });
  });
  router.patch('/:id', (req, res) => {
    service.rename(res.locals.context, res.locals.id, req.body.name);
    res.sendStatus(204);
  });
  router.delete('/:id', (req, res) => {
    service.remove(res.locals.context, res.locals.id, req.body.token);
    res.sendStatus(204);
  });
  router.use((error, req, res, next) => {
    if (error.code === 'LAST_PASSKEY') return res.status(409).json({ message: error.message });
    if (error instanceof ManagementError) return res.status(error.status).json({ message: error.message });
    return res.status(500).json({ message: 'İşlem tamamlanamadı.' });
  });
  return router;
}
