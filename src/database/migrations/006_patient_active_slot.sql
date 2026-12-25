-- Bir hastanın aynı başlangıç zamanında yalnızca bir planlanmış randevusu olabilir.
CREATE UNIQUE INDEX appointments_patient_active_slot ON appointments(patient_id, starts_at)
  WHERE status = 'scheduled';
