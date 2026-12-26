import { Router } from 'express';
import { resolveUser, requireAuth, requireRole } from '../middleware/authorization.js';
import { requestOrigin } from '../middleware/requestOrigin.js';
import { AppointmentService, AppointmentError } from '../services/appointment.service.js';

export function parseId(value) {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new AppointmentError(400, 'Geçersiz kayıt numarası.');
  }
  return Number(value);
}

export function checkWrite(req, res, next) {
  if (!req.session.logoutToken || req.get('x-csrf-token') !== req.session.logoutToken) {
    return res.status(403).json({ message: 'Güvenlik kontrolü başarısız. Sayfayı yenileyin.' });
  }
  if (!req.is('application/json')) return res.sendStatus(415);
  return next();
}

export function sendAppointmentError(error, req, res, next) {
  if (error instanceof AppointmentError) return res.status(error.status).json({ message: error.message, code: error.code });
  return next(error);
}

export function createAppointmentRouter(database) {
  const router = Router();
  const service = new AppointmentService(database);
  const patient = requireRole('patient');
  const doctor = requireRole('doctor');
  const write = [requestOrigin, checkWrite];
  router.use(resolveUser(database), requireAuth);

  router.get('/', (req, res) => {
    res.json(service.list(req.session.authenticatedUserId, req.user.role));
  });
  router.get('/doctors', patient, (req, res) => res.json(service.doctors(req.session.authenticatedUserId)));
  router.get('/availability', patient, (req, res) => {
    res.json(service.availability(parseId(req.query.doctorId), req.query.date, req.session.authenticatedUserId));
  });
  router.post('/', patient, write, (req, res) => {
    res.status(201).json(service.book(req.session.authenticatedUserId, req.body));
  });
  router.patch('/fee', doctor, write, (req, res) => {
    service.setFee(req.session.authenticatedUserId, req.body.fee);
    res.sendStatus(204);
  });
  router.get('/calendar', doctor, (req, res) => {
    res.json(service.calendar(req.session.authenticatedUserId, req.query.from, Number(req.query.days)));
  });
  for (const [action, method] of [['close', 'closeTimes'], ['open', 'openTimes']]) {
    router.patch('/calendar/' + action, doctor, write, (req, res) => {
      const { doctorId, startsAt, date } = req.body;
      if (doctorId !== undefined && doctorId !== req.session.authenticatedUserId) {
        throw new AppointmentError(403, 'Yalnızca kendi takviminizi değiştirebilirsiniz.');
      }
      service[method](req.session.authenticatedUserId, { startsAt, date });
      res.sendStatus(204);
    });
  }
  router.get('/:id', (req, res) => {
    res.json(service.detail(req.session.authenticatedUserId, parseId(req.params.id)));
  });
  router.get('/:id/calendar.ics', (req, res) => {
    const file = service.calendarFile(req.session.authenticatedUserId, parseId(req.params.id));
    res.set('Content-Disposition', 'attachment; filename="randevu.ics"').type('text/calendar').send(file);
  });
  // Taşıma ve iptal iki role de açıktır, hangi kuralın uygulanacağını veritabanındaki rol belirler.
  router.get('/:id/availability', (req, res) => {
    res.json(service.moveOptions(req.session.authenticatedUserId, req.user.role, parseId(req.params.id), req.query.date));
  });
  router.patch('/:id/reschedule', write, (req, res) => {
    const { from, startsAt } = req.body;
    service.reschedule(req.session.authenticatedUserId, req.user.role, parseId(req.params.id), from, startsAt);
    res.sendStatus(204);
  });
  for (const [action, ...guards] of [
    ['cancel'], ['withdraw', patient], ['approve', doctor], ['reject', doctor], ['complete', doctor],
    ['no-show', doctor],    ['pay', doctor], ['unpay', doctor],
  ]) {
    router.patch('/:id/' + action, ...guards, write, (req, res) => {
      service.transition(req.session.authenticatedUserId, req.user.role, parseId(req.params.id), action,
        req.body.reason, req.body.from);
      res.sendStatus(204);
    });
  }
  router.use(sendAppointmentError);
  return router;
}
