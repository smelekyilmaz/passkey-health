-- Doktorun tanıtımı. NULL "belirtilmedi" demektir.
ALTER TABLE users ADD COLUMN experience_years INTEGER
  CHECK (experience_years IS NULL OR (role = 'doctor'
    AND typeof(experience_years) = 'integer' AND experience_years BETWEEN 0 AND 60));
ALTER TABLE users ADD COLUMN bio TEXT
  CHECK (bio IS NULL OR (role = 'doctor' AND length(trim(bio)) >= 1 AND length(bio) <= 300));

CREATE TABLE favorites (
  patient_id INTEGER NOT NULL REFERENCES users(id),
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  PRIMARY KEY (patient_id, doctor_id),
  CHECK (patient_id <> doctor_id)
) WITHOUT ROWID;

CREATE TABLE waitlist (
  id INTEGER PRIMARY KEY,
  patient_id INTEGER NOT NULL REFERENCES users(id),
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  date TEXT NOT NULL CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  UNIQUE (patient_id, doctor_id, date),
  CHECK (patient_id <> doctor_id)
);
CREATE INDEX waitlist_doctor_date ON waitlist(doctor_id, date);

-- Puanı veren, randevunun hastasıdır. Doktora dönen hiçbir sorgu bu tabloyu okumaz.
CREATE TABLE ratings (
  appointment_id INTEGER PRIMARY KEY REFERENCES appointments(id),
  score INTEGER NOT NULL CHECK (typeof(score) = 'integer' AND score BETWEEN 1 AND 5),
  updated_at INTEGER NOT NULL CHECK (updated_at >= 0)
);

-- Bekleme listesi bildiriminin randevusu yoktur, bu yüzden tablo aynı transaction içinde yeniden kurulur.
ALTER TABLE notifications RENAME TO previous_notifications;
CREATE TABLE notifications (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  event_id INTEGER UNIQUE REFERENCES appointment_events(id),
  doctor_id INTEGER REFERENCES users(id),
  open_date TEXT,
  created_at INTEGER CHECK (created_at IS NULL OR created_at >= 0),
  read_at INTEGER CHECK (read_at IS NULL OR read_at >= 0),
  CHECK (
    (event_id IS NOT NULL AND doctor_id IS NULL AND open_date IS NULL AND created_at IS NULL)
    OR (event_id IS NULL AND doctor_id IS NOT NULL AND open_date IS NOT NULL AND created_at IS NOT NULL)
  )
);
INSERT INTO notifications (id, user_id, event_id, read_at)
SELECT id, user_id, event_id, read_at FROM previous_notifications;
DROP TABLE previous_notifications;
CREATE INDEX notifications_user ON notifications(user_id, id DESC);
