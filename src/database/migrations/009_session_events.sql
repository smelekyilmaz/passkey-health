ALTER TABLE security_events RENAME TO previous_security_events;
CREATE TABLE security_events (
  id INTEGER PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'REGISTER_SUCCESS', 'REGISTER_FAILED', 'LOGIN_SUCCESS', 'LOGIN_FAILED', 'PASSKEY_FAILED',
    'PASSKEY_ADDED', 'PASSKEY_RENAMED', 'PASSKEY_REMOVED', 'LOGOUT',
    'SESSION_CLOSED', 'OTHER_SESSIONS_CLOSED', 'PASSKEY_SESSIONS_CLOSED'
  )),
  success INTEGER NOT NULL CHECK (success IN (0, 1)),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  CHECK (
    (event_type IN ('REGISTER_SUCCESS', 'LOGIN_SUCCESS', 'PASSKEY_ADDED',
      'PASSKEY_RENAMED', 'PASSKEY_REMOVED', 'LOGOUT',
      'SESSION_CLOSED', 'OTHER_SESSIONS_CLOSED', 'PASSKEY_SESSIONS_CLOSED') AND success = 1)
    OR
    (event_type IN ('REGISTER_FAILED', 'LOGIN_FAILED', 'PASSKEY_FAILED') AND success = 0)
  )
);

INSERT INTO security_events (id, user_id, event_type, success, created_at)
SELECT id, user_id, event_type, success, created_at FROM previous_security_events;
DROP TABLE previous_security_events;

CREATE INDEX security_events_user_created_idx
  ON security_events(user_id, created_at DESC, id DESC);
