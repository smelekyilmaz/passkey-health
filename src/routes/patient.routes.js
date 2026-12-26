import { Router } from 'express';
import { requireAuth, requireRole, resolveUser } from '../middleware/authorization.js';
import { requestOrigin } from '../middleware/requestOrigin.js';
import { AppointmentService } from '../services/appointment.service.js';
import { PatientChoicesService } from '../services/patientChoices.service.js';
import { checkWrite, parseId, sendAppointmentError } from './appointment.routes.js';

export function createPatientRouter(database) {
  const router = Router();
  const appointments = new AppointmentService(database);
  const choices = new PatientChoicesService(database);
  const write = [requestOrigin, checkWrite];
  router.use(resolveUser(database), requireAuth, requireRole('patient'));

  for (const [method, favorite] of [['put', true], ['delete', false]]) {
    router[method]('/favorites/:doctorId', write, (req, res) => {
      choices.setFavorite(req.session.authenticatedUserId, parseId(req.params.doctorId), favorite);
      res.sendStatus(204);
    });
  }
  router.get('/overview', (req, res) => res.json(appointments.patientOverview(req.session.authenticatedUserId)));
  router.get('/waitlist', (req, res) => {
    res.json({ entries: appointments.waitlistEntries(req.session.authenticatedUserId) });
  });
  router.post('/waitlist', write, (req, res) => {
    res.status(201).json(appointments.joinWaitlist(req.session.authenticatedUserId, req.body.doctorId, req.body.date));
  });
  router.delete('/waitlist/:id', write, (req, res) => {
    appointments.leaveWaitlist(req.session.authenticatedUserId, parseId(req.params.id));
    res.sendStatus(204);
  });
  router.get('/visits/:id', (req, res) => {
    res.json(choices.visit(req.session.authenticatedUserId, parseId(req.params.id)));
  });
  router.put('/visits/:id/rating', write, (req, res) => {
    choices.rate(req.session.authenticatedUserId, parseId(req.params.id), req.body.score);
    res.sendStatus(204);
  });
  router.use(sendAppointmentError);
  return router;
}
