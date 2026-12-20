ALTER TABLE users ADD COLUMN specialty TEXT
  CHECK (specialty IS NULL OR (role = 'doctor' AND length(trim(specialty)) BETWEEN 1 AND 80));
UPDATE users SET specialty = 'Genel Tıp' WHERE role = 'doctor';

CREATE TABLE appointments (
  id INTEGER PRIMARY KEY,
  patient_id INTEGER NOT NULL REFERENCES users(id),
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  starts_at INTEGER NOT NULL CHECK (starts_at > 0 AND starts_at % 1800000 = 0),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'cancelled')),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at),
  CHECK (patient_id <> doctor_id)
);

CREATE UNIQUE INDEX appointments_active_slot ON appointments(doctor_id, starts_at)
  WHERE status = 'scheduled';
CREATE INDEX appointments_patient_time ON appointments(patient_id, starts_at);
CREATE INDEX appointments_doctor_time ON appointments(doctor_id, starts_at);
