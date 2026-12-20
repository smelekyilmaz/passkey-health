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
  router.use(createAuthenticationRateLimit(rateLimitOptions));
  router.post('/options', controller.options);
  router.post('/verify', controller.verify);

  return router;
}

export function createSessionRouter() {
  const router = Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    return next();
  });
  router.get('/', (req, res) => {
    res.status(200).json({
      success: true,
      authenticated: Number.isSafeInteger(req.session?.authenticatedUserId)
        && req.session.authenticatedUserId > 0,
    });
  });
  return router;
}
