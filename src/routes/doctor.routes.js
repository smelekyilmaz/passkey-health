import { Router } from 'express';
import { requireAuth, requireRole, resolveUser } from '../middleware/authorization.js';
import { requestOrigin } from '../middleware/requestOrigin.js';
import { DoctorPanelService } from '../services/doctorPanel.service.js';
import { checkWrite, parseId, sendAppointmentError } from './appointment.routes.js';

export function createDoctorRouter(database) {
  const router = Router();
  const service = new DoctorPanelService(database);
  router.use(resolveUser(database), requireAuth, requireRole('doctor'));

  router.get('/summary', (req, res) => {
    res.json(service.summary(req.session.authenticatedUserId, req.query.month));
  });
  router.get('/visits/:id', (req, res) => {
    res.json(service.visit(req.session.authenticatedUserId, parseId(req.params.id)));
  });
  router.patch('/visits/:id/note', requestOrigin, checkWrite, (req, res) => {
    res.json(service.setNote(req.session.authenticatedUserId, parseId(req.params.id), req.body.note));
  });
  router.patch('/profile', requestOrigin, checkWrite, (req, res) => {
    res.json(service.setIntroduction(req.session.authenticatedUserId, req.body));
  });
  router.use(sendAppointmentError);
  return router;
}
