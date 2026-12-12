import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { closeDatabase, openDatabase } from '../src/database/connection.js';
import { applyMigrations } from '../src/database/migrate.js';
import { decodeWebAuthnUserId, UserRepository } from '../src/database/repositories/user.repository.js';

describe('UserRepository', () => {
  let database;
  let users;

  beforeEach(() => {
    database = openDatabase({ databasePath: ':memory:' });
    applyMigrations(database);
    users = new UserRepository(database);
  });

  afterEach(() => closeDatabase(database));

  it('kullanıcıyı normalize eder ve kişisel bilgi içermeyen 32 baytlık WebAuthn kimliği üretir', () => {
    const user = users.createUser({
      username: '  Patient.One ',
      email: '  PATIENT@Example.Test ',
      displayName: '  Patient One  ',
    });

    assert.equal(user.username, 'patient.one');
    assert.equal(user.email, 'patient@example.test');
    assert.equal(user.displayName, 'Patient One');
    assert.match(user.webAuthnUserId, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(decodeWebAuthnUserId(user.webAuthnUserId).byteLength, 32);
    assert.equal(user.lastLoginAt, null);
    assert.ok(Number.isInteger(user.createdAt));
    assert.equal('emailVerified' in user, false);
    assert.equal('passwordHash' in user, false);
  });

  it('kullanıcı aramalarını ID, normalize edilmiş kullanıcı adı/e-posta ve WebAuthn ID ile yapar', () => {
    const user = users.createUser({ username: 'Member', email: 'member@example.test' });

    assert.equal(users.findUserById(user.id).id, user.id);
    assert.equal(users.findUserByUsername(' MEMBER ').id, user.id);
    assert.equal(users.findUserByEmail('MEMBER@EXAMPLE.TEST').id, user.id);
    assert.equal(users.findUserByWebAuthnUserId(user.webAuthnUserId).id, user.id);
    assert.equal(users.findUserById(999), null);
  });

  it('kayıt seçenekleri için önceden üretilen WebAuthn kullanıcı kimliğini değiştirmeden saklar', () => {
    const webAuthnUserId = Buffer.alloc(32, 7).toString('base64url');
    const user = users.createUser({
      username: 'registration-id',
      email: 'registration-id@example.test',
      webAuthnUserId,
    });

    assert.equal(user.webAuthnUserId, webAuthnUserId);
    assert.equal(users.findUserByWebAuthnUserId(webAuthnUserId).id, user.id);
  });

  it('normalize edilmiş yinelenen e-posta adresini reddeder', () => {
    users.createUser({ username: 'first', email: 'person@example.test' });

    assert.throws(() => users.createUser({
      username: 'second',
      email: ' PERSON@EXAMPLE.TEST ',
    }));
  });

  it('normalize edilmiş yinelenen kullanıcı adını reddeder', () => {
    users.createUser({ username: 'same-name', email: 'first@example.test' });

    assert.throws(() => users.createUser({
      username: ' SAME-NAME ',
      email: 'second@example.test',
    }));
  });

  it('WebAuthn kullanıcı kimliğinin yinelenmesini veritabanı kısıtıyla reddeder', () => {
    const user = users.createUser({ username: 'unique-id', email: 'unique@example.test' });
    const now = Date.now();

    assert.throws(() => database.prepare(`
      INSERT INTO users (webauthn_user_id, username, email, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(user.webAuthnUserId, 'another-user', 'another@example.test', now, now));
  });

  it('boş kullanıcı adı ve e-posta kabul etmez', () => {
    assert.throws(() => users.createUser({ username: '  ', email: 'valid@example.test' }), /boş olamaz/);
    assert.throws(() => users.createUser({ username: 'valid', email: '  ' }), /boş olamaz/);
  });

  it('son giriş zamanını milisaniye timestamp olarak günceller', () => {
    const user = users.createUser({ username: 'login', email: 'login@example.test' });
    const timestamp = Date.now();

    assert.equal(users.updateLastLogin(user.id, timestamp), true);
    assert.equal(users.findUserById(user.id).lastLoginAt, timestamp);
    assert.equal(users.updateLastLogin(999, timestamp), false);
  });

  it('WebAuthn kimliği çözücüsü hatalı uzunluk ve biçimi reddeder', () => {
    assert.throws(() => decodeWebAuthnUserId('not-a-user-id'));
    assert.throws(() => decodeWebAuthnUserId('A'.repeat(42)));
  });
});