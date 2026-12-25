ALTER TABLE users ADD COLUMN approval_mode TEXT NOT NULL DEFAULT 'manual'
  CHECK (approval_mode = 'manual' OR (approval_mode = 'auto' AND role = 'doctor'));

-- Durum kısıtı değiştiği için tablo aynı transaction içinde yeniden kurulur.
ALTER TABLE appointments RENAME TO previous_appointments;
CREATE TABLE appointments (
  id INTEGER PRIMARY KEY,
  patient_id INTEGER NOT NULL REFERENCES users(id),
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  starts_at INTEGER NOT NULL CHECK (starts_at > 0 AND starts_at % 1800000 = 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'scheduled', 'completed', 'cancelled', 'rejected')),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at),
  previous_starts_at INTEGER CHECK (previous_starts_at IS NULL
    OR (previous_starts_at > 0 AND previous_starts_at % 1800000 = 0 AND previous_starts_at <> starts_at)),
  closed_by TEXT CHECK (closed_by IS NULL
    OR (closed_by = 'doctor' AND status IN ('cancelled', 'rejected'))
    OR (closed_by = 'patient' AND status = 'cancelled')),
  reason TEXT CHECK (reason IS NULL
    OR (closed_by IS NOT NULL AND closed_by = 'doctor' AND length(trim(reason)) BETWEEN 1 AND 200)),
  CHECK (patient_id <> doctor_id)
);

-- Bu sürümden önce randevuyu yalnızca hasta iptal edebiliyordu.
INSERT INTO appointments (id, patient_id, doctor_id, starts_at, status, created_at, updated_at, closed_by)
SELECT id, patient_id, doctor_id, starts_at, status, created_at, updated_at,
       CASE WHEN status = 'cancelled' THEN 'patient' END
FROM previous_appointments;
DROP TABLE previous_appointments;

-- Bekleyen talep de saati dolu tutar.
CREATE UNIQUE INDEX appointments_active_slot ON appointments(doctor_id, starts_at)
  WHERE status IN ('pending', 'scheduled');
CREATE UNIQUE INDEX appointments_patient_active_slot ON appointments(patient_id, starts_at)
  WHERE status IN ('pending', 'scheduled');
CREATE INDEX appointments_patient_time ON appointments(patient_id, starts_at);
CREATE INDEX appointments_doctor_time ON appointments(doctor_id, starts_at);
