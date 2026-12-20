import { Router } from 'express';
import { resolveUser, requireAuth, requireRole } from '../middleware/authorization.js';
import { requestOrigin } from '../middleware/requestOrigin.js';
import { AppointmentService, AppointmentError } from '../services/appointment.service.js';

function parseId(value) {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new AppointmentError(400, 'Geçersiz kayıt numarası.');
  }
  return Number(value);
}

function checkWrite(req, res, next) {
  if (!req.session.logoutToken || req.get('x-csrf-token') !== req.session.logoutToken) {
    return res.status(403).json({ message: 'Güvenlik kontrolü başarısız. Sayfayı yenileyin.' });
  }
  if (!req.is('application/json')) return res.sendStatus(415);
  return next();
}

export function createAppointmentRouter(database) {
  const router = Router();
  const service = new AppointmentService(database);
  const patient = requireRole('patient');
  const write = [requestOrigin, checkWrite];
  router.use(resolveUser(database), requireAuth);

  router.get('/', (req, res) => {
    res.json(service.list(req.session.authenticatedUserId, req.user.role));
  });
  router.get('/doctors', patient, (req, res) => res.json(service.doctors()));
  router.get('/availability', patient, (req, res) => {
    res.json({ slots: service.availability(parseId(req.query.doctorId), req.query.date) });
  });
  router.post('/', patient, write, (req, res) => {
    const { doctorId, startsAt } = req.body;
    res.status(201).json(service.book(req.session.authenticatedUserId, doctorId, startsAt));
  });
  for (const [action, role] of [['cancel', 'patient'], ['complete', 'doctor']]) {
    router.patch('/:id/' + action, requireRole(role), write, (req, res) => {
      service.transition(req.session.authenticatedUserId, parseId(req.params.id), action);
      res.sendStatus(204);
    });
  }
  router.use((error, req, res, next) => {
    if (error instanceof AppointmentError) return res.status(error.status).json({ message: error.message });
    return next(error);
  });
  return router;
}
