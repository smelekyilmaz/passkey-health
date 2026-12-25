import { Router } from 'express';
import { createRegistrationRateLimit } from '../middleware/registrationRateLimit.js';
import { requestOrigin } from '../middleware/requestOrigin.js';
import { createRegistrationController } from '../controllers/registration.controller.js';

export function createRegistrationRouter({ registrationService, challengeService, rateLimitOptions }) {
  const router = Router();
  const controller = createRegistrationController({ registrationService, challengeService });

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!req.is('application/json')) {
      return res.status(415).json({
        success: false,
        error: {
          code: 'JSON_REQUIRED',
          message: 'Kayıt isteği JSON biçiminde gönderilmelidir.',
        },
      });
    }
    return next();
  });
  router.use(requestOrigin);
  router.use(createRegistrationRateLimit(rateLimitOptions));
  router.post('/options', controller.options(false));
  router.post('/doctor/options', controller.options(true));
  router.post('/verify', controller.verify);

  return router;
}