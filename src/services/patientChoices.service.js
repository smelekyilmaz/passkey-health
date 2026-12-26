import { AppointmentError } from './appointment.service.js';

// Favoriler ve puanlar. Her sorgu oturumdaki hastanın kimliğiyle sınırlıdır.
export class PatientChoicesService {
  constructor(database) {
    this.database = database;
    this.isDoctor = database.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'doctor'");
    this.addFavorite = database.prepare('INSERT INTO favorites (patient_id, doctor_id) VALUES (?, ?) ON CONFLICT DO NOTHING');
    this.deleteFavorite = database.prepare('DELETE FROM favorites WHERE patient_id = ? AND doctor_id = ?');
    this.ownVisit = database.prepare(`
      SELECT a.doctor_id AS doctorId, a.status, r.score
      FROM appointments a LEFT JOIN ratings r ON r.appointment_id = a.id
      WHERE a.id = ? AND a.patient_id = ?
    `);
    this.saveRating = database.prepare(`
      INSERT INTO ratings (appointment_id, score, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(appointment_id) DO UPDATE SET score = excluded.score, updated_at = excluded.updated_at
    `);
  }

  setFavorite(patientId, doctorId, favorite) {
    if (!this.isDoctor.get(doctorId)) throw new AppointmentError(404, 'Doktor bulunamadı.');
    if (favorite) this.addFavorite.run(patientId, doctorId);
    else this.deleteFavorite.run(patientId, doctorId);
  }

  visit(patientId, id) {
    const visit = this.ownVisit.get(id, patientId);
    if (!visit) throw new AppointmentError(404, 'Randevu bulunamadı.');
    return { doctorId: visit.doctorId, score: visit.score };
  }

  rate(patientId, id, score) {
    this.database.transaction(() => {
      const visit = this.ownVisit.get(id, patientId);
      if (!visit) throw new AppointmentError(404, 'Randevu bulunamadı.');
      if (!Number.isInteger(score) || score < 1 || score > 5) {
        throw new AppointmentError(400, '1 ile 5 arasında bir puan seçin.');
      }
      if (visit.status !== 'completed') {
        throw new AppointmentError(409, 'Yalnızca tamamlanmış randevuya puan verebilirsiniz.');
      }
      this.saveRating.run(id, score, Date.now());
    }).immediate();
  }
}
