export class AppointmentRepository {
  constructor(database) {
    // Üçten az puanda ortalama tek tek puanları açığa çıkarabileceği için döndürülmez.
    this.doctors = database.prepare(`
      SELECT u.id, COALESCE(u.display_name, u.username) AS name,
             COALESCE(u.specialty, 'Genel Tıp') AS specialty, u.consultation_fee AS fee,
             u.experience_years AS experienceYears, u.bio,
             COALESCE(r.total, 0) AS ratingCount, CASE WHEN r.total >= 3 THEN round(r.average, 1) END AS ratingAverage,
             EXISTS (SELECT 1 FROM favorites WHERE patient_id = ? AND doctor_id = u.id) AS favorite
      FROM users u LEFT JOIN (
        SELECT a.doctor_id, count(*) AS total, avg(r.score) AS average
        FROM ratings r JOIN appointments a ON a.id = r.appointment_id GROUP BY a.doctor_id
      ) r ON r.doctor_id = u.id
      WHERE u.role = 'doctor' ORDER BY specialty, name, u.id
    `);
    this.unnamedDoctors = database.prepare("SELECT id FROM users WHERE role = 'doctor' AND display_name IS NULL").pluck();
    this.doctor = database.prepare("SELECT 1 FROM users WHERE role = 'doctor' AND id = ?");
    this.approvalMode = database.prepare('SELECT approval_mode FROM users WHERE id = ?').pluck();
    this.fee = database.prepare('SELECT consultation_fee FROM users WHERE id = ?').pluck();
    this.setFee = database.prepare(`
      UPDATE users SET consultation_fee = ?, updated_at = ? WHERE id = ? AND role = 'doctor'
    `);
    this.busy = database.prepare(`
      SELECT starts_at FROM appointments
      WHERE doctor_id = ? AND status IN ('pending', 'scheduled') AND starts_at BETWEEN ? AND ?
    `).pluck();
    this.allBusy = database.prepare(`
      SELECT doctor_id AS doctorId, starts_at AS startsAt FROM appointments
      WHERE status IN ('pending', 'scheduled') AND starts_at > ?
    `);
    this.allBlocks = database.prepare(`
      SELECT doctor_id AS doctorId, starts_at AS startsAt FROM doctor_blocks WHERE starts_at > ?
    `);
    this.blocks = database.prepare(`
      SELECT starts_at FROM doctor_blocks WHERE doctor_id = ? AND starts_at BETWEEN ? AND ? ORDER BY starts_at
    `).pluck();
    this.addBlock = database.prepare(`
      INSERT INTO doctor_blocks (doctor_id, starts_at, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING
    `);
    this.removeBlocks = database.prepare(`
      DELETE FROM doctor_blocks WHERE doctor_id = ? AND starts_at BETWEEN ? AND ? AND starts_at > ?
    `);
    this.departments = database.prepare(`
      SELECT DISTINCT COALESCE(specialty, 'Genel Tıp') FROM users WHERE role = 'doctor'
    `).pluck();
    this.patientBusy = database.prepare(`
      SELECT 1 FROM appointments WHERE patient_id = ? AND starts_at = ? AND status IN ('pending', 'scheduled')
    `);
    this.patientBusyDay = database.prepare(`
      SELECT starts_at FROM appointments
      WHERE patient_id = ? AND status IN ('pending', 'scheduled') AND starts_at BETWEEN ? AND ?
    `).pluck();
    this.patientCounts = database.prepare(`
      SELECT COALESCE(sum(status = 'scheduled' AND starts_at > @now), 0) AS upcoming,
             COALESCE(sum(status = 'pending' AND starts_at > @now), 0) AS pending,
             COALESCE(sum(status = 'completed'), 0) AS completed
      FROM appointments WHERE patient_id = @patientId
    `);
    this.patientNext = database.prepare(`
      SELECT a.id, a.starts_at AS startsAt, COALESCE(d.display_name, d.username) AS doctor,
             COALESCE(d.specialty, 'Genel Tıp') AS specialty
      FROM appointments a JOIN users d ON d.id = a.doctor_id
      WHERE a.patient_id = ? AND a.status = 'scheduled' AND a.starts_at > ? ORDER BY a.starts_at LIMIT 1
    `);
    this.patientName = database.prepare('SELECT COALESCE(display_name, username) FROM users WHERE id = ?').pluck();
    const summary = `
      SELECT a.id, a.starts_at AS startsAt, a.status, a.previous_starts_at AS previousStartsAt,
             a.closed_by AS closedBy, a.reason, a.visit_reason AS visitReason, a.visit_type AS visitType,
             a.fee, a.paid_at AS paidAt,
             COALESCE(d.specialty, 'Genel Tıp') AS specialty
    `;
    this.patientList = database.prepare(summary + `, a.doctor_id AS doctorId,
        COALESCE(d.display_name, d.username) AS doctor, d.approval_mode = 'manual' AS needsApproval
      FROM appointments a JOIN users d ON d.id = a.doctor_id
      WHERE a.patient_id = ? ORDER BY a.starts_at, a.id
    `);
    this.doctorList = database.prepare(summary + `,
        COALESCE(p.display_name, p.username) AS patient
      FROM appointments a JOIN users d ON d.id = a.doctor_id JOIN users p ON p.id = a.patient_id
      WHERE a.doctor_id = ? ORDER BY a.starts_at, a.id
    `);
    this.detail = database.prepare(summary + `,
        COALESCE(d.display_name, d.username) AS doctor, COALESCE(p.display_name, p.username) AS patient,
        d.approval_mode = 'manual' AS needsApproval
      FROM appointments a JOIN users d ON d.id = a.doctor_id JOIN users p ON p.id = a.patient_id
      WHERE a.id = @id AND @userId IN (a.patient_id, a.doctor_id)
    `);
    this.insert = database.prepare(`
      INSERT INTO appointments (patient_id, doctor_id, starts_at, status, visit_type, visit_reason, fee, created_at, updated_at)
      VALUES (@patientId, @doctorId, @startsAt, @status, @visitType, @visitReason, @fee, @now, @now)
      ON CONFLICT(doctor_id, starts_at) WHERE status IN ('pending', 'scheduled') DO NOTHING
      RETURNING id, starts_at AS startsAt, status
    `);
    // Durum ve zaman koşulu UPDATE içindedir, eş zamanlı isteklerden yalnızca biri satırı değiştirir.
    // from, işlemi yapan kişinin ekranda gördüğü saattir. Randevu bu sırada taşındıysa satır değişmez.
    const update = (changes, condition) => database.prepare(`
      UPDATE appointments SET ${changes}, updated_at = @now
      WHERE id = @id AND ${condition} AND (@from IS NULL OR starts_at = @from)
      RETURNING patient_id AS patientId, doctor_id AS doctorId, starts_at AS startsAt
    `);
    this.transitions = {
      patient: {
        withdraw: update("status = 'cancelled', closed_by = 'patient'",
          "patient_id = @userId AND status = 'pending' AND starts_at > @now"),
        cancel: update("status = 'cancelled', closed_by = 'patient'",
          "patient_id = @userId AND status = 'scheduled' AND starts_at > @now"),
      },
      doctor: {
        approve: update("status = 'scheduled'",
          "doctor_id = @userId AND status = 'pending' AND starts_at > @now"),
        reject: update("status = 'rejected', closed_by = 'doctor', reason = @reason",
          "doctor_id = @userId AND status = 'pending' AND starts_at > @now"),
        cancel: update("status = 'cancelled', closed_by = 'doctor', reason = @reason",
          "doctor_id = @userId AND status = 'scheduled' AND starts_at > @now"),
        complete: update("status = 'completed'",
          "doctor_id = @userId AND status = 'scheduled' AND starts_at <= @now"),
        'no-show': update("status = 'no_show'",
          "doctor_id = @userId AND status = 'scheduled' AND starts_at <= @now"),
        pay: update('paid_at = @now',
          "doctor_id = @userId AND status = 'completed' AND fee > 0 AND paid_at IS NULL"),
        unpay: update('paid_at = NULL',
          "doctor_id = @userId AND status = 'completed' AND paid_at IS NOT NULL"),
      },
    };
    const change = 'previous_starts_at = starts_at, starts_at = @startsAt, status = @status';
    this.move = {
      doctor: update(change, "doctor_id = @userId AND status = 'scheduled' AND starts_at > @now"),
      patient: update(change, "patient_id = @userId AND status IN ('pending', 'scheduled') AND starts_at > @now"),
    };
    const owned = (column) => database.prepare(`
      SELECT patient_id AS patientId, doctor_id AS doctorId, starts_at AS startsAt, status FROM appointments
      WHERE id = ? AND ${column} = ?
    `);
    this.owned = { doctor: owned('doctor_id'), patient: owned('patient_id') };
  }
}
