-- Doktorun kapattığı saatler. Tam gün kapatma, günün bütün saatlerini ekler.
CREATE TABLE doctor_blocks (
  doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  starts_at INTEGER NOT NULL CHECK (starts_at > 0 AND starts_at % 1800000 = 0),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  PRIMARY KEY (doctor_id, starts_at)
) WITHOUT ROWID;

ALTER TABLE appointments ADD COLUMN visit_reason TEXT
  CHECK (visit_reason IS NULL OR length(trim(visit_reason)) BETWEEN 1 AND 200);
