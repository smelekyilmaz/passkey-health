-- Not ayrı tabloda durur, randevu ve bildirim sorguları bu tabloyu okumaz.
CREATE TABLE doctor_notes (
  appointment_id INTEGER PRIMARY KEY REFERENCES appointments(id),
  note TEXT NOT NULL CHECK (typeof(note) = 'text' AND length(trim(note)) >= 1 AND length(note) <= 500),
  updated_at INTEGER NOT NULL CHECK (updated_at >= 0)
);
