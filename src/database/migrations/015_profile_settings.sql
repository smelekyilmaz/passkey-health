-- Hesap sahibinin seçtiği avatar rengi. NULL varsayılan renk demektir.
ALTER TABLE users ADD COLUMN avatar_color TEXT
  CHECK (avatar_color IS NULL OR avatar_color IN
    ('teal', 'blue', 'violet', 'rose', 'orange', 'green', 'pink', 'slate'));

-- Yeni olay türü için güvenlik olayları ve ona bağlı bildirimler aynı transaction içinde yeniden kurulur.
-- Bildirimler önce yeni tabloya taşınır, böylece eski olay tablosu silinirken hiçbir bildirim silinmez.
ALTER TABLE security_events RENAME TO previous_security_events;
CREATE TABLE security_events (
  id INTEGER PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'REGISTER_SUCCESS', 'REGISTER_FAILED', 'LOGIN_SUCCESS', 'LOGIN_FAILED', 'PASSKEY_FAILED',
    'PASSKEY_ADDED', 'PASSKEY_RENAMED', 'PASSKEY_REMOVED', 'LOGOUT',
    'SESSION_CLOSED', 'OTHER_SESSIONS_CLOSED', 'PASSKEY_SESSIONS_CLOSED', 'PROFILE_UPDATED'
  )),
  success INTEGER NOT NULL CHECK (success IN (0, 1)),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  CHECK (
    (event_type IN ('REGISTER_SUCCESS', 'LOGIN_SUCCESS', 'PASSKEY_ADDED',
      'PASSKEY_RENAMED', 'PASSKEY_REMOVED', 'LOGOUT',
      'SESSION_CLOSED', 'OTHER_SESSIONS_CLOSED', 'PASSKEY_SESSIONS_CLOSED', 'PROFILE_UPDATED') AND success = 1)
    OR
    (event_type IN ('REGISTER_FAILED', 'LOGIN_FAILED', 'PASSKEY_FAILED') AND success = 0)
  )
);
INSERT INTO security_events (id, user_id, event_type, success, created_at)
SELECT id, user_id, event_type, success, created_at FROM previous_security_events;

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
  UNIQUE (appointment_id, open_date)
);
INSERT INTO notifications (id, user_id, event_id, doctor_id, open_date, created_at, read_at,
  appointment_id, starts_at, security_event_id)
SELECT id, user_id, event_id, doctor_id, open_date, created_at, read_at,
  appointment_id, starts_at, security_event_id FROM previous_notifications;

DROP TABLE previous_notifications;
DROP TABLE previous_security_events;

CREATE INDEX notifications_user ON notifications(user_id, id DESC);
CREATE INDEX security_events_user_created_idx
  ON security_events(user_id, created_at DESC, id DESC);
