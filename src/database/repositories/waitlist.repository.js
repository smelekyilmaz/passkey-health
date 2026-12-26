export class WaitlistRepository {
  constructor(database) {
    this.join = database.prepare(`
      INSERT INTO waitlist (patient_id, doctor_id, date, created_at) VALUES (?, ?, ?, ?)
      ON CONFLICT DO NOTHING RETURNING id
    `);
    this.leave = database.prepare('DELETE FROM waitlist WHERE id = ? AND patient_id = ?');
    this.leaveDay = database.prepare('DELETE FROM waitlist WHERE patient_id = ? AND doctor_id = ? AND date = ?');
    this.deletePast = database.prepare('DELETE FROM waitlist WHERE date < ?');
    this.find = database.prepare('SELECT id FROM waitlist WHERE patient_id = ? AND doctor_id = ? AND date = ?').pluck();
    this.list = database.prepare(`
      SELECT w.id, w.doctor_id AS doctorId, w.date, COALESCE(d.display_name, d.username) AS doctor
      FROM waitlist w JOIN users d ON d.id = w.doctor_id
      WHERE w.patient_id = ? AND w.date >= ? ORDER BY w.date, doctor, w.id
    `);
    this.notify = database.prepare(`
      INSERT INTO notifications (user_id, doctor_id, open_date, created_at)
      SELECT patient_id, doctor_id, date, @now FROM waitlist WHERE doctor_id = @doctorId AND date = @date ORDER BY id
    `);
    this.ownDay = database.prepare(`
      SELECT 1 FROM appointments WHERE patient_id = ? AND doctor_id = ? AND starts_at BETWEEN ? AND ?
        AND status IN ('pending', 'scheduled')
    `);
  }
}
