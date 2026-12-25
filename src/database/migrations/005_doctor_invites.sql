CREATE TABLE doctor_invites (
  digest BLOB PRIMARY KEY NOT NULL CHECK (length(digest) = 32),
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
