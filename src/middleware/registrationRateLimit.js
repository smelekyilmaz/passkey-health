import { rateLimit } from 'express-rate-limit';

export function createRegistrationRateLimit({ limit = 10, windowMs = 15 * 60 * 1000 } = {}) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler(req, res) {
      res.status(429).json({
        success: false,
        error: {
          code: 'REGISTRATION_RATE_LIMITED',
          message: 'Çok sayıda kayıt isteği gönderildi. Lütfen daha sonra yeniden deneyin.',
        },
      });
    },
  });
}