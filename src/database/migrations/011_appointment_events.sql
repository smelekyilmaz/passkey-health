-- Randevu hareketleri. Bu sürümden önceki randevular için geçmiş uydurulmaz, tablo boş başlar.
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
    OR (event_type = 'CANCELLED' AND actor IN ('patient', 'doctor'))
    OR (event_type IN ('REJECTED', 'RESCHEDULED', 'COMPLETED', 'PAID', 'UNPAID') AND actor = 'doctor')
  )
);
CREATE INDEX appointment_events_appointment ON appointment_events(appointment_id, id);

-- Metin saklanmaz. Bir hareket en fazla bir kişiye bildirilir.
CREATE TABLE notifications (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  event_id INTEGER NOT NULL UNIQUE REFERENCES appointment_events(id),
  read_at INTEGER CHECK (read_at IS NULL OR read_at >= 0)
);
CREATE INDEX notifications_user ON notifications(user_id, id DESC);
