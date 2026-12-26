-- NULL "belirtilmedi" demektir. Eski doktor ve randevular ücretsiz sayılmaz.
ALTER TABLE users ADD COLUMN consultation_fee INTEGER
  CHECK (consultation_fee IS NULL OR (role = 'doctor'
    AND typeof(consultation_fee) = 'integer' AND consultation_fee BETWEEN 0 AND 100000));

-- Randevu istendiği andaki ücret. Doktorun sonraki değişikliği bu değeri etkilemez.
ALTER TABLE appointments ADD COLUMN fee INTEGER
  CHECK (fee IS NULL OR (typeof(fee) = 'integer' AND fee BETWEEN 0 AND 100000));

-- Doktorun "Ödendi" işareti. NULL ise ücret klinikte ödenecektir.
ALTER TABLE appointments ADD COLUMN paid_at INTEGER
  CHECK (paid_at IS NULL OR (paid_at >= 0 AND status = 'completed' AND fee IS NOT NULL AND fee > 0));
