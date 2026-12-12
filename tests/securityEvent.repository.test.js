import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { closeDatabase, openDatabase } from '../src/database/connection.js';
import { applyMigrations } from '../src/database/migrate.js';
import {
  SECURITY_EVENT_TYPES,
  SecurityEventRepository,
} from '../src/database/repositories/securityEvent.repository.js';
import { UserRepository } from '../src/database/repositories/user.repository.js';

describe('SecurityEventRepository', () => {
  let database;
  let users;
  let events;
  let user;

  beforeEach(() => {
    database = openDatabase({ databasePath: ':memory:' });
    applyMigrations(database);
    users = new UserRepository(database);
    events = new SecurityEventRepository(database);
    user = users.createUser({ username: 'security', email: 'security@example.test' });
  });

  afterEach(() => closeDatabase(database));

  it('güvenlik olayını kullanıcı ve UTC Unix milisaniye zamanı ile kaydeder', () => {
    const createdAt = Date.now();
    const event = events.createSecurityEvent({
      userId: user.id,
      eventType: SECURITY_EVENT_TYPES.LOGIN_SUCCESS,
      success: true,
      createdAt,
    });

    assert.equal(event.userId, user.id);
    assert.equal(event.eventType, 'LOGIN_SUCCESS');
    assert.equal(event.success, true);
    assert.equal(event.createdAt, createdAt);
  });

  it('olay türü ile başarı değerinin çelişmesini ve bilinmeyen türleri reddeder', () => {
    assert.throws(() => events.createSecurityEvent({
      userId: user.id,
      eventType: SECURITY_EVENT_TYPES.LOGIN_FAILED,
      success: true,
    }));
    assert.throws(() => events.createSecurityEvent({
      userId: user.id,
      eventType: 'SESSION_TOKEN_CAPTURED',
      success: true,
    }));
  });

  it('olayları yalnızca kullanıcıya göre, en yeniden eskiye sıralı ve limitli listeler', () => {
    events.createSecurityEvent({ userId: user.id, eventType: 'LOGIN_SUCCESS', success: true, createdAt: 100 });
    events.createSecurityEvent({ userId: user.id, eventType: 'LOGIN_FAILED', success: false, createdAt: 200 });
    events.createSecurityEvent({ userId: user.id, eventType: 'LOGOUT', success: true, createdAt: 300 });
    const otherUser = users.createUser({ username: 'other', email: 'other@example.test' });
    events.createSecurityEvent({ userId: otherUser.id, eventType: 'LOGIN_SUCCESS', success: true, createdAt: 400 });

    const result = events.findSecurityEventsByUserId(user.id, { limit: 2 });
    assert.deepEqual(result.map((event) => event.createdAt), [300, 200]);
    assert.deepEqual(result.map((event) => event.success), [true, false]);
    assert.ok(result.every((event) => event.userId === user.id));
    assert.throws(() => events.findSecurityEventsByUserId(user.id, { limit: 0 }), RangeError);
    assert.throws(() => events.findSecurityEventsByUserId(user.id, { limit: 101 }), RangeError);
  });

  it('kullanıcı silinince ilişkili olay anonim kalır ve Passkey kayıtları cascade silinir', () => {
    events.createSecurityEvent({ userId: user.id, eventType: 'REGISTER_SUCCESS', success: true });
    database.prepare(`
      INSERT INTO passkeys (user_id, credential_id, public_key, name, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(user.id, 'cascade_credential', Buffer.from([1, 2, 3]), 'Test', 1, 1);
    database.prepare('DELETE FROM users WHERE id = ?').run(user.id);

    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM passkeys').get().count, 0);
    assert.equal(database.prepare('SELECT user_id FROM security_events').get().user_id, null);
    assert.deepEqual(database.pragma('foreign_key_check'), []);
  });
});