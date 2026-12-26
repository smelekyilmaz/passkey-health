import { rateLimit } from 'express-rate-limit';

export function createPublicRateLimit({ limit = 60, windowMs = 60 * 1000 } = {}) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler(req, res) {
      res.status(429).json({
        success: false,
        error: {
          code: 'PUBLIC_RATE_LIMITED',
          message: 'Çok sayıda istek gönderildi. Lütfen birazdan yeniden deneyin.',
        },
      });
    },
  });
}
