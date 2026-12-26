-- Durum ve hareket kısıtları değiştiği için randevu tablosu ve ona bağlı tablolar aynı transaction içinde yeniden kurulur.
-- Eski kayıtların tamamı kimlikleriyle birlikte korunur.
ALTER TABLE appointments RENAME TO previous_appointments;
CREATE TABLE appointments (
  id INTEGER PRIMARY KEY,
  patient_id INTEGER NOT NULL REFERENCES users(id),
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  starts_at INTEGER NOT NULL CHECK (starts_at > 0 AND starts_at % 1800000 = 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'scheduled', 'completed', 'cancelled', 'rejected', 'no_show')),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at),
  previous_starts_at INTEGER CHECK (previous_starts_at IS NULL
    OR (previous_starts_at > 0 AND previous_starts_at % 1800000 = 0 AND previous_starts_at <> starts_at)),
  closed_by TEXT CHECK (closed_by IS NULL
    OR (closed_by = 'doctor' AND status IN ('cancelled', 'rejected'))
    OR (closed_by = 'patient' AND status = 'cancelled')),
  reason TEXT CHECK (reason IS NULL
    OR (closed_by IS NOT NULL AND closed_by = 'doctor' AND length(trim(reason)) BETWEEN 1 AND 200)),
  visit_reason TEXT CHECK (visit_reason IS NULL OR length(trim(visit_reason)) BETWEEN 1 AND 200),
  fee INTEGER CHECK (fee IS NULL OR (typeof(fee) = 'integer' AND fee BETWEEN 0 AND 100000)),
  paid_at INTEGER CHECK (paid_at IS NULL
    OR (paid_at >= 0 AND status = 'completed' AND fee IS NOT NULL AND fee > 0)),
  -- NULL "belirtilmedi" demektir, eski randevulara tür uydurulmaz.
  visit_type TEXT CHECK (visit_type IS NULL OR visit_type IN ('first', 'control')),
  CHECK (patient_id <> doctor_id)
);
INSERT INTO appointments (id, patient_id, doctor_id, starts_at, status, created_at, updated_at,
  previous_starts_at, closed_by, reason, visit_reason, fee, paid_at)
SELECT id, patient_id, doctor_id, starts_at, status, created_at, updated_at,
  previous_starts_at, closed_by, reason, visit_reason, fee, paid_at
FROM previous_appointments;

ALTER TABLE appointment_events RENAME TO previous_events;
CREATE TABLE appointment_events (
  id INTEGER PRIMARY KEY,
  appointment_id INTEGER NOT NULL REFERENCES appointments(id),
  event_type TEXT NOT NULL,
  actor TEXT NOT NULL,
  starts_at INTEGER NOT NULL CHECK (starts_at > 0),
  previous_starts_at INTEGER CHECK ((event_type = 'RESCHEDULED') = (previous_starts_at IS NOT NULL)),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  CHECK (
    (event_type IN ('REQUESTED', 'WITHDRAWN') AND actor = 'patient')
    OR (event_type = 'APPROVED' AND actor IN ('doctor', 'system'))
    OR (event_type IN ('CANCELLED', 'RESCHEDULED') AND actor IN ('patient', 'doctor'))
    OR (event_type IN ('REJECTED', 'COMPLETED', 'NO_SHOW', 'PAID', 'UNPAID') AND actor = 'doctor')
  )
);
INSERT INTO appointment_events (id, appointment_id, event_type, actor, starts_at, previous_starts_at, created_at)
SELECT id, appointment_id, event_type, actor, starts_at, previous_starts_at, created_at FROM previous_events;

-- Dört bildirim türü: randevu hareketi, bekleme listesi, randevu hatırlatması ve hesap güvenliği.
ALTER TABLE notifications RENAME TO previous_notifications;
CREATE TABLE notifications (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id INTEGER UNIQUE REFERENCES appointment_events(id),
  doctor_id INTEGER REFERENCES users(id),
  open_date TEXT,
  created_at INTEGER CHECK (created_at IS NULL OR created_at >= 0),
  read_at INTEGER CHECK (read_at IS NULL OR read_at >= 0),
  appointment_id INTEGER REFERENCES appointments(id),
  starts_at INTEGER,
  security_event_id INTEGER UNIQUE REFERENCES security_events(id) ON DELETE CASCADE,
  CHECK ((event_id IS NOT NULL) + (doctor_id IS NOT NULL) + (appointment_id IS NOT NULL)
    + (security_event_id IS NOT NULL) = 1),
  CHECK ((open_date IS NOT NULL) = (doctor_id IS NOT NULL OR appointment_id IS NOT NULL)),
  CHECK ((created_at IS NOT NULL) = (doctor_id IS NOT NULL OR appointment_id IS NOT NULL)),
  CHECK ((starts_at IS NOT NULL) = (appointment_id IS NOT NULL)),
  -- Bir randevunun aynı günü için tek hatırlatma olur.
  UNIQUE (appointment_id, open_date)
);
INSERT INTO notifications (id, user_id, event_id, doctor_id, open_date, created_at, read_at)
SELECT id, user_id, event_id, doctor_id, open_date, created_at, read_at FROM previous_notifications;

ALTER TABLE doctor_notes RENAME TO previous_notes;
CREATE TABLE doctor_notes (
  appointment_id INTEGER PRIMARY KEY REFERENCES appointments(id),
  note TEXT NOT NULL CHECK (typeof(note) = 'text' AND length(trim(note)) >= 1 AND length(note) <= 500),
  updated_at INTEGER NOT NULL CHECK (updated_at >= 0)
);
INSERT INTO doctor_notes SELECT appointment_id, note, updated_at FROM previous_notes;

ALTER TABLE ratings RENAME TO previous_ratings;
CREATE TABLE ratings (
  appointment_id INTEGER PRIMARY KEY REFERENCES appointments(id),
  score INTEGER NOT NULL CHECK (typeof(score) = 'integer' AND score BETWEEN 1 AND 5),
  updated_at INTEGER NOT NULL CHECK (updated_at >= 0)
);
INSERT INTO ratings SELECT appointment_id, score, updated_at FROM previous_ratings;

DROP TABLE previous_ratings;
DROP TABLE previous_notes;
DROP TABLE previous_notifications;
DROP TABLE previous_events;
DROP TABLE previous_appointments;

CREATE UNIQUE INDEX appointments_active_slot ON appointments(doctor_id, starts_at)
  WHERE status IN ('pending', 'scheduled');
CREATE UNIQUE INDEX appointments_patient_active_slot ON appointments(patient_id, starts_at)
  WHERE status IN ('pending', 'scheduled');
CREATE INDEX appointments_patient_time ON appointments(patient_id, starts_at);
CREATE INDEX appointments_doctor_time ON appointments(doctor_id, starts_at);
CREATE INDEX appointment_events_appointment ON appointment_events(appointment_id, id);
CREATE INDEX notifications_user ON notifications(user_id, id DESC);
