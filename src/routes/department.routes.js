import { Router } from 'express';
import { AppointmentService } from '../services/appointment.service.js';

// Girişsiz okunur, bu nedenle yalnızca bölüm adlarını döndürür.
export function createDepartmentRouter(database) {
  const router = Router();
  const service = new AppointmentService(database);
  router.get('/', (req, res) => {
    res.set('Cache-Control', 'no-store').json({ departments: service.departments() });
  });
  return router;
}
