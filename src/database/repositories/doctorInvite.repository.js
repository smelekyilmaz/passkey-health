import { createHash, randomBytes } from 'node:crypto';

const digest = (code) => createHash('sha256').update(code).digest();

export class DoctorInviteRepository {
  constructor(database) {
    this.database = database;
  }

  issue() {
    const code = randomBytes(32).toString('base64url');
    const expiresAt = Date.now() + 30 * 60 * 1000;
    this.database.prepare('INSERT INTO doctor_invites (digest, expires_at) VALUES (?, ?)')
      .run(digest(code), expiresAt);
    return code;
  }

  findActive(code) {
    if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(code)) return null;
    const hash = digest(code);
    const found = this.database.prepare(`
      SELECT 1 FROM doctor_invites WHERE digest = ? AND used_at IS NULL AND expires_at > ?
    `).get(hash, Date.now());
    return found ? hash : null;
  }

  consume(hash) {
    const now = Date.now();
    return this.database.prepare(`
      UPDATE doctor_invites SET used_at = ?
      WHERE digest = ? AND used_at IS NULL AND expires_at > ?
    `).run(now, hash, now).changes === 1;
  }
}
