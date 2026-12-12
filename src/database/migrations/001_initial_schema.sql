CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  webauthn_user_id TEXT NOT NULL UNIQUE CHECK (length(webauthn_user_id) > 0),
  username TEXT NOT NULL UNIQUE CHECK (length(trim(username)) > 0),
  email TEXT NOT NULL UNIQUE CHECK (length(trim(email)) > 0),
  display_name TEXT,
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  updated_at INTEGER NOT NULL CHECK (updated_at >= 0),
  last_login_at INTEGER CHECK (last_login_at IS NULL OR last_login_at >= 0)
);

CREATE TABLE passkeys (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL UNIQUE CHECK (length(credential_id) > 0),
  public_key BLOB NOT NULL CHECK (typeof(public_key) = 'blob' AND length(public_key) > 0),
  counter INTEGER NOT NULL DEFAULT 0 CHECK (counter >= 0),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  transports TEXT CHECK (
    transports IS NULL OR
    CASE WHEN json_valid(transports) THEN json_type(transports) = 'array' ELSE 0 END
  ),
  device_type TEXT CHECK (device_type IS NULL OR device_type IN ('singleDevice', 'multiDevice')),
  backed_up INTEGER CHECK (backed_up IS NULL OR backed_up IN (0, 1)),
  aaguid TEXT CHECK (aaguid IS NULL OR length(trim(aaguid)) > 0),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  updated_at INTEGER NOT NULL CHECK (updated_at >= 0),
  last_used_at INTEGER CHECK (last_used_at IS NULL OR last_used_at >= 0)
);

CREATE INDEX passkeys_user_id_idx ON passkeys(user_id);

CREATE TABLE security_events (
  id INTEGER PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'REGISTER_SUCCESS', 'REGISTER_FAILED', 'LOGIN_SUCCESS', 'LOGIN_FAILED',
    'PASSKEY_ADDED', 'PASSKEY_RENAMED', 'PASSKEY_REMOVED', 'LOGOUT'
  )),
  success INTEGER NOT NULL CHECK (success IN (0, 1)),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  CHECK (
    (event_type IN ('REGISTER_SUCCESS', 'LOGIN_SUCCESS', 'PASSKEY_ADDED',
      'PASSKEY_RENAMED', 'PASSKEY_REMOVED', 'LOGOUT') AND success = 1)
    OR
    (event_type IN ('REGISTER_FAILED', 'LOGIN_FAILED') AND success = 0)
  )
);

CREATE INDEX security_events_user_created_idx
  ON security_events(user_id, created_at DESC, id DESC);