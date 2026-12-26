import { Router } from 'express';
import { AppointmentEventRepository } from '../database/repositories/appointmentEvent.repository.js';
import { requireAuth, resolveUser } from '../middleware/authorization.js';
import { requestOrigin } from '../middleware/requestOrigin.js';
import { AppointmentError } from '../services/appointment.service.js';
import { checkWrite, parseId, sendAppointmentError } from './appointment.routes.js';

export function createNotificationRouter(database) {
  const router = Router();
  const repo = new AppointmentEventRepository(database);

  // Sayfa bu ucu kendiliğinden de çağırır, bu yüzden istek oturum süresini hiçbir zaman uzatmaz.
  router.get('/', resolveUser(database, { passive: true }), requireAuth, (req, res) => {
    if (req.user.role === 'patient') repo.remind(req.user.id, Date.now());
    const notifications = repo.notifications.all(req.user.id).map((entry) => ({ ...entry, read: Boolean(entry.read) }));
    res.json({ unread: repo.unreadCount.get(req.user.id), notifications });
  });

  router.use(resolveUser(database), requireAuth, requestOrigin, checkWrite);
  // upTo, listeden sonra gelen ve henüz görülmemiş bildirimin okundu sayılmasını önler.
  router.patch('/read-all', (req, res) => {
    const { upTo } = req.body;
    if (!Number.isSafeInteger(upTo) || upTo < 1) throw new AppointmentError(400, 'Bildirim listesini yenileyin.');
    repo.markAllRead.run(Date.now(), req.session.authenticatedUserId, upTo);
    res.sendStatus(204);
  });
  router.patch('/:id/read', (req, res) => {
    const id = parseId(req.params.id);
    const userId = req.session.authenticatedUserId;
    if (!repo.owns.get(id, userId)) throw new AppointmentError(404, 'Bildirim bulunamadı.');
    repo.markRead.run(Date.now(), id, userId);
    res.sendStatus(204);
  });
  router.use(sendAppointmentError);
  return router;
}
