// Buradaki her sorgu doktor kimliğiyle sınırlıdır.
export class DoctorPanelRepository {
  constructor(database) {
    const patient = 'COALESCE(p.display_name, p.username) AS patient';
    this.hasAppointments = database.prepare('SELECT 1 FROM appointments WHERE doctor_id = ? LIMIT 1');
    this.pendingCount = database.prepare(`
      SELECT count(*) FROM appointments WHERE doctor_id = ? AND status = 'pending' AND starts_at > ?
    `).pluck();
    this.next = database.prepare(`
      SELECT a.id, a.starts_at AS startsAt, a.status, ${patient}
      FROM appointments a JOIN users p ON p.id = a.patient_id
      WHERE a.doctor_id = ? AND a.status = 'scheduled' AND a.starts_at > ? ORDER BY a.starts_at LIMIT 1
    `);
    // Süresi dolmuş talep, iptal ve ret günün programında yer tutmaz.
    this.day = database.prepare(`
      SELECT a.id, a.starts_at AS startsAt, a.status, ${patient}
      FROM appointments a JOIN users p ON p.id = a.patient_id
      WHERE a.doctor_id = @doctorId AND a.starts_at >= @from AND a.starts_at < @to
        AND (a.status IN ('scheduled', 'completed', 'no_show') OR (a.status = 'pending' AND a.starts_at > @now))
      ORDER BY a.starts_at, a.id
    `);
    this.month = database.prepare(`
      SELECT starts_at AS startsAt, status, fee, paid_at IS NOT NULL AS paid FROM appointments
      WHERE doctor_id = ? AND starts_at >= ? AND starts_at < ?
    `);
    this.visit = database.prepare(`
      SELECT id, patient_id AS patientId, starts_at AS startsAt FROM appointments WHERE id = ? AND doctor_id = ?
    `);
    const earlier = `
      FROM appointments WHERE doctor_id = @doctorId AND patient_id = @patientId
        AND (starts_at, id) < (@startsAt, @id)
    `;
    this.previous = database.prepare(`
      SELECT starts_at AS startsAt, status ${earlier} ORDER BY starts_at DESC, id DESC LIMIT 10
    `);
    this.previousCount = database.prepare('SELECT count(*) ' + earlier).pluck();
    this.note = database.prepare('SELECT note FROM doctor_notes WHERE appointment_id = ?').pluck();
    this.saveNote = database.prepare(`
      INSERT INTO doctor_notes (appointment_id, note, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(appointment_id) DO UPDATE SET note = excluded.note, updated_at = excluded.updated_at
    `);
    this.saveIntroduction = database.prepare(`
      UPDATE users SET experience_years = @experienceYears, bio = @bio, updated_at = @now
      WHERE id = @doctorId AND role = 'doctor'
    `);
    this.deleteNote = database.prepare('DELETE FROM doctor_notes WHERE appointment_id = ?');
  }
}
