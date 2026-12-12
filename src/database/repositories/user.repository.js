import { randomBytes } from 'node:crypto';

const USER_COLUMNS = `
  id,
  webauthn_user_id AS webAuthnUserId,
  username,
  email,
  display_name AS displayName,
  created_at AS createdAt,
  updated_at AS updatedAt,
  last_login_at AS lastLoginAt
`;

function normalizeRequiredValue(value, label) {
  if (typeof value !== 'string') {
    throw new TypeError(`${label} metin olmalıdır.`);
  }

  const normalized = value.trim().toLowerCase();
  if (normalized.length === 0) {
    throw new TypeError(`${label} boş olamaz.`);
  }
  return normalized;
}

function assertUserId(userId) {
  if (!Number.isSafeInteger(userId) || userId < 1) {
    throw new TypeError('Kullanıcı kimliği pozitif bir tam sayı olmalıdır.');
  }
}

function assertTimestamp(timestamp) {
  if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
    throw new TypeError('Zaman değeri UTC Unix milisaniye tam sayısı olmalıdır.');
  }
}

export function normalizeUsername(username) {
  return normalizeRequiredValue(username, 'Kullanıcı adı');
}

export function normalizeEmail(email) {
  return normalizeRequiredValue(email, 'E-posta');
}

export function decodeWebAuthnUserId(webAuthnUserId) {
  if (typeof webAuthnUserId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(webAuthnUserId)) {
    throw new TypeError('WebAuthn kullanıcı kimliği Base64URL metni olmalıdır.');
  }

  const bytes = Buffer.from(webAuthnUserId, 'base64url');
  if (bytes.length !== 32 || bytes.toString('base64url') !== webAuthnUserId) {
    throw new TypeError('WebAuthn kullanıcı kimliği 32 baytlık Base64URL değer olmalıdır.');
  }
  return new Uint8Array(bytes);
}

export class UserRepository {
  constructor(database) {
    this.database = database;
    this.insertUser = database.prepare(`
      INSERT INTO users (webauthn_user_id, username, email, display_name, created_at, updated_at)
      VALUES (@webAuthnUserId, @username, @email, @displayName, @createdAt, @updatedAt)
    `);
    this.findById = database.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`);
    this.findByUsername = database.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE username = ?`);
    this.findByEmail = database.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE email = ?`);
    this.findByWebAuthnUserId = database.prepare(
      `SELECT ${USER_COLUMNS} FROM users WHERE webauthn_user_id = ?`,
    );
    this.updateLogin = database.prepare(`
      UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?
    `);
  }

  createUser({
    username,
    email,
    displayName = null,
    webAuthnUserId = randomBytes(32).toString('base64url'),
  }) {
    const normalizedUsername = normalizeUsername(username);
    const normalizedEmail = normalizeEmail(email);
    decodeWebAuthnUserId(webAuthnUserId);
    if (displayName !== null && typeof displayName !== 'string') {
      throw new TypeError('Görünen ad metin veya null olmalıdır.');
    }

    const now = Date.now();
    const result = this.insertUser.run({
      webAuthnUserId,
      username: normalizedUsername,
      email: normalizedEmail,
      displayName: displayName?.trim() || null,
      createdAt: now,
      updatedAt: now,
    });
    return this.findById.get(Number(result.lastInsertRowid));
  }

  findUserById(userId) {
    assertUserId(userId);
    return this.findById.get(userId) ?? null;
  }

  findUserByUsername(username) {
    return this.findByUsername.get(normalizeUsername(username)) ?? null;
  }

  findUserByEmail(email) {
    return this.findByEmail.get(normalizeEmail(email)) ?? null;
  }

  findUserByWebAuthnUserId(webAuthnUserId) {
    decodeWebAuthnUserId(webAuthnUserId);
    return this.findByWebAuthnUserId.get(webAuthnUserId) ?? null;
  }

  updateLastLogin(userId, lastLoginAt = Date.now()) {
    assertUserId(userId);
    assertTimestamp(lastLoginAt);
    return this.updateLogin.run(lastLoginAt, lastLoginAt, userId).changes > 0;
  }
}