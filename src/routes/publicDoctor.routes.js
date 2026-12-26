import { Router } from 'express';
import { createPublicRateLimit } from '../middleware/publicRateLimit.js';
import { AppointmentService } from '../services/appointment.service.js';

// Girişsiz okunur, alanlar serviste tek tek seçilir. Oturum açmaz ve çerez yazmaz.
export function createPublicDoctorRouter(database, { rateLimitOptions } = {}) {
  const router = Router();
  const service = new AppointmentService(database);
  router.get('/', createPublicRateLimit(rateLimitOptions), (req, res) => {
    res.set('Cache-Control', 'no-store').json({ doctors: service.publicDoctors() });
  });
  return router;
}
