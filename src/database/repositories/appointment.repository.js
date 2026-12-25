export class AppointmentRepository {
  constructor(database) {
    const doctors = `
      SELECT id, COALESCE(display_name, username) AS name,
             COALESCE(specialty, 'Genel Tıp') AS specialty
      FROM users WHERE role = 'doctor'
    `;
    this.doctors = database.prepare(doctors + ' ORDER BY specialty, name, id');
    this.doctor = database.prepare(doctors + ' AND id = ?');
    this.busy = database.prepare(`
      SELECT starts_at FROM appointments
      WHERE doctor_id = ? AND status = 'scheduled' AND starts_at BETWEEN ? AND ?
    `).pluck();
    this.allBusy = database.prepare(`
      SELECT doctor_id AS doctorId, starts_at AS startsAt FROM appointments
      WHERE status = 'scheduled' AND starts_at > ?
    `);
    this.departments = database.prepare(`
      SELECT DISTINCT COALESCE(specialty, 'Genel Tıp') FROM users WHERE role = 'doctor'
    `).pluck();
    this.patientBusy = database.prepare(`
      SELECT 1 FROM appointments WHERE patient_id = ? AND starts_at = ? AND status = 'scheduled'
    `);
    const summary = `
      SELECT a.id, a.starts_at AS startsAt, a.status,
             COALESCE(d.specialty, 'Genel Tıp') AS specialty
    `;
    this.patientList = database.prepare(summary + `,
        COALESCE(d.display_name, d.username) AS doctor
      FROM appointments a JOIN users d ON d.id = a.doctor_id
      WHERE a.patient_id = ? ORDER BY a.starts_at, a.id
    `);
    this.doctorList = database.prepare(summary + `,
        COALESCE(p.display_name, p.username) AS patient
      FROM appointments a JOIN users d ON d.id = a.doctor_id JOIN users p ON p.id = a.patient_id
      WHERE a.doctor_id = ? ORDER BY a.starts_at, a.id
    `);
    this.insert = database.prepare(`
      INSERT INTO appointments (patient_id, doctor_id, starts_at, created_at, updated_at)
      VALUES (@patientId, @doctorId, @startsAt, @now, @now)
      ON CONFLICT(doctor_id, starts_at) WHERE status = 'scheduled' DO NOTHING
      RETURNING id, starts_at AS startsAt, status
    `);
    this.cancel = database.prepare(`
      UPDATE appointments SET status = 'cancelled', updated_at = @now
      WHERE id = @id AND patient_id = @userId AND status = 'scheduled' AND starts_at > @now
    `);
    this.complete = database.prepare(`
      UPDATE appointments SET status = 'completed', updated_at = @now
      WHERE id = @id AND doctor_id = @userId AND status = 'scheduled' AND starts_at <= @now
    `);
    this.patientOwns = database.prepare('SELECT 1 FROM appointments WHERE id = ? AND patient_id = ?');
    this.doctorOwns = database.prepare('SELECT 1 FROM appointments WHERE id = ? AND doctor_id = ?');
  }
}
