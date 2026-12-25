import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { closeDatabase, openDatabase } from '../src/database/connection.js';
import { applyMigrations, loadMigrations } from '../src/database/migrate.js';

const openMemoryDatabase = () => openDatabase({ databasePath: ':memory:' });
const openDatabases = new Set();

function createMigratedMemoryDatabase() {
  const database = openMemoryDatabase();
  openDatabases.add(database);
  applyMigrations(database);
  return database;
}

afterEach(() => {
  for (const database of openDatabases) {
    closeDatabase(database);
  }
  openDatabases.clear();
});

describe('SQLite bağlantısı ve migration sistemi', () => {
  it('bellek bağlantısında foreign keys ve busy timeout ayarlarını etkinleştirir', () => {
    const database = createMigratedMemoryDatabase();

    assert.equal(database.pragma('foreign_keys', { simple: true }), 1);
    assert.equal(database.pragma('busy_timeout', { simple: true }), 5000);
    assert.equal(database.pragma('journal_mode', { simple: true }), 'memory');
  });

  it('ilk migration beklenen tabloları, indeksleri ve kısıtları oluşturur', () => {
    const database = createMigratedMemoryDatabase();
    const tableNames = database.prepare(`
      SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name
    `).all().map((row) => row.name);

    assert.deepEqual(tableNames, ['appointments', 'doctor_invites', 'passkeys', 'schema_migrations', 'security_events', 'users']);
    assert.equal(database.prepare(
      'SELECT COUNT(*) AS count FROM schema_migrations WHERE version = 1 AND name = ?',
    ).get('initial_schema').count, 1);
    assert.equal(database.pragma('integrity_check', { simple: true }), 'ok');
    assert.deepEqual(database.pragma('foreign_key_check'), []);
    assert.equal(database.prepare(
      "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'index' AND name IN (?, ?)",
    ).get('passkeys_user_id_idx', 'security_events_user_created_idx').count, 2);
  });

  it('migration tekrar çalıştırıldığında kayıtları ve sürüm bilgisini korur', () => {
    const database = openMemoryDatabase();
    openDatabases.add(database);
    applyMigrations(database, loadMigrations().slice(0, 1));
    database.prepare(`
      INSERT INTO users (webauthn_user_id, username, email, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `).run('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'existing', 'existing@example.test', 1, 1);

    database.prepare(`
      INSERT INTO security_events (user_id, event_type, success, created_at) VALUES (?, ?, ?, ?)
    `).run(1, 'LOGIN_SUCCESS', 1, 100);
    const firstRun = applyMigrations(database);
    const secondRun = applyMigrations(database);

    assert.deepEqual(secondRun, firstRun);
    assert.deepEqual(database.prepare('SELECT * FROM security_events').all(), [
      { id: 1, user_id: 1, event_type: 'LOGIN_SUCCESS', success: 1, created_at: 100 },
    ]);
    assert.deepEqual(database.pragma('foreign_key_check'), []);
    assert.equal(database.prepare('SELECT role FROM users').get().role, 'patient');
    assert.throws(() => database.prepare('UPDATE users SET role = ?').run('admin'), /CHECK/);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM users').get().count, 1);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get().count, 6);
  });

  it('004 mevcut doktoru ve hastayı korur, yalnızca doktora uzmanlık atar', () => {
    const database = openMemoryDatabase();
    openDatabases.add(database);
    applyMigrations(database, loadMigrations().slice(0, 3));
    const insert = database.prepare(`
      INSERT INTO users (webauthn_user_id, username, email, role, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const role of ['doctor', 'patient']) {
      insert.run(role, role, role + '@example.test', role, 1, 1);
    }
    applyMigrations(database);
    assert.deepEqual(database.prepare('SELECT role, specialty FROM users ORDER BY id').all(), [
      { role: 'doctor', specialty: 'Genel Tıp' },
      { role: 'patient', specialty: null },
    ]);
    assert.equal(database.prepare('SELECT count(*) AS n FROM appointments').get().n, 0);
    assert.deepEqual(database.pragma('foreign_key_check'), []);
  });

  describe('006 hasta ve saat tekilliği', () => {
    function createVersionFive() {
      const database = openMemoryDatabase();
      openDatabases.add(database);
      applyMigrations(database, loadMigrations().slice(0, 5));
      const user = database.prepare(`
        INSERT INTO users (webauthn_user_id, username, email, role, created_at, updated_at)
        VALUES (@name, @name, @name || '@example.test', @role, 1, 1)
      `);
      user.run({ name: 'patient', role: 'patient' });
      user.run({ name: 'doctor-a', role: 'doctor' });
      user.run({ name: 'doctor-b', role: 'doctor' });
      const book = (doctorId, status = 'scheduled') => database.prepare(`
        INSERT INTO appointments (patient_id, doctor_id, starts_at, status, created_at, updated_at)
        VALUES (1, ?, 1800000, ?, 1, 1)
      `).run(doctorId, status);
      return { database, book };
    }

    it('önceki şemadaki kayıtları korur ve ikinci planlanmış kaydı veritabanında engeller', () => {
      const { database, book } = createVersionFive();
      book(2, 'cancelled');
      book(2);
      const before = database.prepare('SELECT * FROM appointments').all();
      applyMigrations(database);

      assert.deepEqual(database.prepare('SELECT * FROM appointments').all(), before);
      assert.throws(() => book(3), { code: 'SQLITE_CONSTRAINT_UNIQUE' });
      book(3, 'cancelled');
      assert.equal(database.pragma('integrity_check', { simple: true }), 'ok');
      assert.deepEqual(database.pragma('foreign_key_check'), []);
    });

    it('çakışan eski kayıt varsa uygulanmaz ve kayıtları değiştirmez', () => {
      const { database, book } = createVersionFive();
      book(2);
      book(3);
      const before = database.prepare('SELECT * FROM appointments').all();

      assert.throws(() => applyMigrations(database), { code: 'SQLITE_CONSTRAINT_UNIQUE' });
      assert.deepEqual(database.prepare('SELECT * FROM appointments').all(), before);
      assert.equal(database.prepare('SELECT max(version) AS version FROM schema_migrations').get().version, 5);
    });
  });

  it('başarısız migration transaction içindeki şema ve migration kaydını rollback eder', () => {
    const database = createMigratedMemoryDatabase();
    database.exec('DROP TABLE schema_migrations');

    assert.throws(() => applyMigrations(database, [{
      version: 1,
      name: 'deliberate_failure',
      sql: 'CREATE TABLE rollback_probe (id INTEGER); INSERT INTO missing_table VALUES (1);',
    }]));

    assert.equal(database.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'rollback_probe'",
    ).get(), undefined);
    assert.equal(database.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'",
    ).get(), undefined);
  });

  it('dosya tabanlı geçici veritabanı kapanıp açılınca veriyi korur', () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'passkey-health-db-'));
    const databasePath = path.join(directory, 'test.sqlite');
    let database;

    try {
      database = openDatabase({ databasePath });
      openDatabases.add(database);
      applyMigrations(database);
      database.prepare(`
        INSERT INTO users (webauthn_user_id, username, email, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?)
      `).run('BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB', 'persisted', 'persisted@example.test', 2, 2);
      assert.equal(statSync(databasePath).mode & 0o777, 0o600);
      closeDatabase(database);
      openDatabases.delete(database);

      database = openDatabase({ databasePath });
      openDatabases.add(database);
      applyMigrations(database);
      assert.equal(database.prepare('SELECT username FROM users').get().username, 'persisted');
      assert.equal(database.pragma('journal_mode', { simple: true }), 'wal');
    } finally {
      if (database) {
        closeDatabase(database);
        openDatabases.delete(database);
      }
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('veritabanının public klasöründe oluşturulmasını engeller', () => {
    assert.throws(() => openDatabase({ databasePath: path.resolve('public', 'unsafe.sqlite') }), /public/);
  });

  it('veritabanı HTTP statik dosya sunumuyla erişilebilir değildir', async () => {
    await request(createApp()).get('/data/passkey.sqlite').expect(404);
  });
});