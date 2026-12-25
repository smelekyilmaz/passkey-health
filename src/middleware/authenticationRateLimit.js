import { rateLimit } from 'express-rate-limit';

export function createAuthenticationRateLimit({
  limit = 40,
  windowMs = 15 * 60 * 1000,
  skipSuccessfulRequests = false,
} = {}) {
  return rateLimit({
    windowMs,
    limit,
    skipSuccessfulRequests,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler(req, res) {
      res.status(429).json({
        success: false,
        error: {
          code: 'AUTHENTICATION_RATE_LIMITED',
          message: 'Çok sayıda giriş isteği gönderildi. Lütfen daha sonra yeniden deneyin.',
        },
      });
    },
  });
}
