import { addDays, clinicDate, daySlots } from '../../services/clinicCalendar.js';

export class AppointmentEventRepository {
  constructor(database) {
    this.insertEvent = database.prepare(`
      INSERT INTO appointment_events (appointment_id, event_type, actor, starts_at, previous_starts_at, created_at)
      VALUES (@appointmentId, @type, @actor, @startsAt, @previousStartsAt, @now)
    `);
    this.insertNotification = database.prepare('INSERT INTO notifications (user_id, event_id) VALUES (?, ?)');
    this.history = database.prepare(`
      SELECT event_type AS type, actor, starts_at AS startsAt, previous_starts_at AS previousStartsAt,
             created_at AS createdAt
      FROM appointment_events WHERE appointment_id = ? ORDER BY id
    `);
    this.recordingSince = database.prepare('SELECT applied_at FROM schema_migrations WHERE version = 11').pluck();
    // Bölüm ve nedenler sağlık bilgisi sayıldığı için sorguya alınmaz.
    this.notifications = database.prepare(`
      SELECT n.id, COALESCE(e.appointment_id, n.appointment_id) AS appointmentId,
             CASE WHEN n.doctor_id IS NOT NULL THEN 'SLOT_OPENED'
               WHEN n.appointment_id IS NOT NULL THEN 'REMINDER'
               WHEN s.event_type = 'LOGIN_SUCCESS' THEN 'SESSION_OPENED'
               WHEN s.id IS NOT NULL THEN s.event_type
               WHEN e.event_type = 'APPROVED' AND e.actor = 'system' THEN 'BOOKED'
               WHEN e.event_type = 'RESCHEDULED' AND e.actor = 'patient' AND NOT EXISTS (
                 SELECT 1 FROM appointment_events x WHERE x.id = e.id + 1 AND x.appointment_id = e.appointment_id
                   AND x.actor = 'system') THEN 'RESCHEDULE_REQUESTED'
               ELSE e.event_type END AS type,
             COALESCE(e.starts_at, n.starts_at) AS startsAt, e.previous_starts_at AS previousStartsAt,
             COALESCE(n.created_at, e.created_at, s.created_at) AS createdAt, n.doctor_id AS doctorId,
             CASE WHEN n.doctor_id IS NOT NULL THEN n.open_date END AS date,
             n.read_at IS NOT NULL AS read, COALESCE(other.display_name, other.username) AS name
      FROM notifications n
      LEFT JOIN appointment_events e ON e.id = n.event_id
      LEFT JOIN appointments a ON a.id = COALESCE(e.appointment_id, n.appointment_id)
      LEFT JOIN security_events s ON s.id = n.security_event_id
      LEFT JOIN users other ON other.id = COALESCE(n.doctor_id,
        CASE WHEN n.user_id = a.patient_id THEN a.doctor_id ELSE a.patient_id END)
      WHERE n.user_id = ? ORDER BY n.id DESC LIMIT 50
    `);
    // Yarınki planlanmış randevu için bir kez yazılır, tekrarını tablodaki benzersizlik kuralı önler.
    this.insertReminders = database.prepare(`
      INSERT INTO notifications (user_id, appointment_id, open_date, starts_at, created_at)
      SELECT patient_id, id, @date, starts_at, @now FROM appointments
      WHERE patient_id = @userId AND status = 'scheduled' AND starts_at BETWEEN @from AND @to
      ON CONFLICT DO NOTHING
    `);
    this.unreadCount = database.prepare(`
      SELECT count(*) FROM notifications WHERE user_id = ? AND read_at IS NULL
    `).pluck();
    this.owns = database.prepare('SELECT 1 FROM notifications WHERE id = ? AND user_id = ?');
    this.markRead = database.prepare(`
      UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL
    `);
    this.markAllRead = database.prepare(`
      UPDATE notifications SET read_at = ? WHERE user_id = ? AND id <= ? AND read_at IS NULL
    `);
  }

  // Zamanlanmış görev yoktur, hasta bildirimlerini okuduğunda çağrılır.
  remind(userId, now) {
    const date = addDays(clinicDate(now), 1);
    const times = daySlots(date);
    this.insertReminders.run({ userId, date, from: times[0], to: times.at(-1), now });
  }

  // Randevuyu değiştiren transaction içinde çağrılır, üç kayıt birlikte yazılır veya geri alınır.
  record({ type, actor, appointmentId, startsAt, previousStartsAt = null, now, notify = null }) {
    const { lastInsertRowid } = this.insertEvent.run({
      type, actor, appointmentId, startsAt, previousStartsAt, now,
    });
    if (notify !== null) this.insertNotification.run(notify, lastInsertRowid);
  }
}
