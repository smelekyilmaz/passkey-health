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

    assert.deepEqual(tableNames, ['appointment_events', 'appointments', 'doctor_blocks', 'doctor_invites', 'doctor_notes', 'favorites', 'notifications', 'passkeys',
      'ratings', 'schema_migrations', 'security_events', 'users', 'waitlist']);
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
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get().count, 15);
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

      assert.deepEqual(database.prepare(`
        SELECT id, patient_id, doctor_id, starts_at, status, created_at, updated_at FROM appointments
      `).all(), before);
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

  describe('007 randevu onayı', () => {
    function createVersionSix() {
      const database = openMemoryDatabase();
      openDatabases.add(database);
      applyMigrations(database, loadMigrations().slice(0, 6));
      const user = database.prepare(`
        INSERT INTO users (webauthn_user_id, username, email, role, specialty, created_at, updated_at)
        VALUES (@name, @name, @name || '@example.test', @role, @specialty, 1, 1)
      `);
      user.run({ name: 'patient', role: 'patient', specialty: null });
      user.run({ name: 'doctor', role: 'doctor', specialty: 'Göz' });
      const insert = database.prepare(`
        INSERT INTO appointments (id, patient_id, doctor_id, starts_at, status, created_at, updated_at)
        VALUES (?, 1, 2, ?, ?, 5, 9)
      `);
      insert.run(3, 1800000, 'cancelled');
      insert.run(7, 1800000, 'scheduled');
      insert.run(9, 3600000, 'completed');
      return database;
    }
    const schema = (database) => database.prepare(`
      SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY name
    `).all();

    it('eski randevuları, kimlikleri ve ilişkileri korur, doktorlar elle onayda başlar', () => {
      const database = createVersionSix();
      const before = database.prepare('SELECT * FROM appointments ORDER BY id').all();
      const users = database.prepare('SELECT * FROM users ORDER BY id').all();
      applyMigrations(database, loadMigrations().slice(0, 7));

      assert.deepEqual(database.prepare('SELECT * FROM appointments ORDER BY id').all(), before.map((row) => ({
        ...row, previous_starts_at: null, closed_by: row.status === 'cancelled' ? 'patient' : null, reason: null,
      })));
      assert.deepEqual(database.prepare('SELECT * FROM users ORDER BY id').all(),
        users.map((row) => ({ ...row, approval_mode: 'manual' })));
      assert.equal(database.pragma('integrity_check', { simple: true }), 'ok');
      assert.deepEqual(database.pragma('foreign_key_check'), []);
      assert.throws(() => database.prepare('DELETE FROM users WHERE id = 2').run(), /FOREIGN KEY/);
      assert.throws(() => database.prepare("UPDATE users SET approval_mode = 'auto' WHERE id = 1").run(), /CHECK/);
    });

    it('yükseltilen şema temiz kurulumla aynıdır', () => {
      const database = createVersionSix();
      applyMigrations(database);
      assert.deepEqual(schema(database), schema(createMigratedMemoryDatabase()));
      assert.deepEqual(database.prepare(`
        SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'appointments' ORDER BY name
      `).pluck().all(), [
        'appointments_active_slot', 'appointments_doctor_time',
        'appointments_patient_active_slot', 'appointments_patient_time',
      ]);
    });

    it('bekleyen talep doktorun ve hastanın saatini veritabanında dolu tutar', () => {
      const database = createVersionSix();
      applyMigrations(database);
      database.exec(`
        INSERT INTO users (webauthn_user_id, username, email, role, created_at, updated_at)
        VALUES ('p2', 'p2', 'p2@example.test', 'patient', 1, 1), ('d2', 'd2', 'd2@example.test', 'doctor', 1, 1)
      `);
      const add = (patient, doctor, status) => database.prepare(`
        INSERT INTO appointments (patient_id, doctor_id, starts_at, status, created_at, updated_at)
        VALUES (?, ?, 5400000, ?, 1, 1)
      `).run(patient, doctor, status);
      add(1, 2, 'pending');
      for (const status of ['pending', 'scheduled']) {
        assert.throws(() => add(3, 2, status), { code: 'SQLITE_CONSTRAINT_UNIQUE' });
        assert.throws(() => add(1, 4, status), { code: 'SQLITE_CONSTRAINT_UNIQUE' });
      }
      add(1, 2, 'rejected');
      add(1, 2, 'cancelled');
      assert.throws(() => add(1, 2, 'unknown'), /CHECK/);
      const change = (sql) => database.prepare('UPDATE appointments SET ' + sql + ' WHERE id = 3').run();
      assert.throws(() => change("reason = 'x'"), /CHECK/);
      assert.throws(() => change("closed_by = 'doctor', reason = '" + 'x'.repeat(201) + "'"), /CHECK/);
      change("closed_by = 'doctor', reason = 'x'");
    });
  });

  it('008 önceki şemadaki kayıtları korur, kapalı saatleri doktora bağlar', () => {
    const database = openMemoryDatabase();
    openDatabases.add(database);
    applyMigrations(database, loadMigrations().slice(0, 7));
    const user = database.prepare(`
      INSERT INTO users (webauthn_user_id, username, email, role, created_at, updated_at)
      VALUES (@name, @name, @name || '@example.test', @role, 1, 1)
    `);
    user.run({ name: 'patient', role: 'patient' });
    user.run({ name: 'doctor', role: 'doctor' });
    database.exec(`
      INSERT INTO appointments (id, patient_id, doctor_id, starts_at, status, created_at, updated_at, closed_by, reason)
      VALUES (4, 1, 2, 1800000, 'pending', 1, 2, NULL, NULL), (6, 1, 2, 3600000, 'rejected', 1, 3, 'doctor', 'dolu')
    `);
    const before = database.prepare('SELECT * FROM appointments ORDER BY id').all();
    applyMigrations(database, loadMigrations().slice(0, 8));

    assert.deepEqual(database.prepare('SELECT * FROM appointments ORDER BY id').all(),
      before.map((row) => ({ ...row, visit_reason: null })));
    assert.equal(database.pragma('integrity_check', { simple: true }), 'ok');
    assert.deepEqual(database.pragma('foreign_key_check'), []);
    const block = database.prepare('INSERT INTO doctor_blocks VALUES (?, ?, 1)');
    block.run(2, 1800000);
    assert.throws(() => block.run(2, 1800000), /UNIQUE/);
    assert.throws(() => block.run(2, 1800001), /CHECK/);
    assert.throws(() => block.run(99, 1800000), /FOREIGN KEY/);
    const reason = database.prepare('UPDATE appointments SET visit_reason = ? WHERE id = 4');
    assert.throws(() => reason.run('x'.repeat(201)), /CHECK/);
    assert.throws(() => reason.run(' '), /CHECK/);
  });

  it('009 önceki güvenlik olaylarını korur ve oturum kapatma olaylarını kabul eder', () => {
    const database = openMemoryDatabase();
    openDatabases.add(database);
    applyMigrations(database, loadMigrations().slice(0, 8));
    database.exec(`
      INSERT INTO users (id, webauthn_user_id, username, email, role, created_at, updated_at)
      VALUES (1, 'x', 'patient', 'patient@example.test', 'patient', 1, 1);
      INSERT INTO security_events (id, user_id, event_type, success, created_at)
      VALUES (3, 1, 'LOGIN_SUCCESS', 1, 10), (7, NULL, 'LOGIN_FAILED', 0, 20), (9, 1, 'LOGOUT', 1, 30);
    `);
    const read = () => database.prepare('SELECT * FROM security_events ORDER BY id').all();
    const before = read();
    applyMigrations(database);

    assert.deepEqual(read(), before);
    assert.equal(database.pragma('integrity_check', { simple: true }), 'ok');
    assert.deepEqual(database.pragma('foreign_key_check'), []);
    const insert = database.prepare('INSERT INTO security_events (user_id, event_type, success, created_at) VALUES (1, ?, ?, 40)');
    for (const type of ['SESSION_CLOSED', 'OTHER_SESSIONS_CLOSED', 'PASSKEY_SESSIONS_CLOSED']) {
      insert.run(type, 1);
      assert.throws(() => insert.run(type, 0), /CHECK/);
    }
    assert.throws(() => insert.run('OTHER', 1), /CHECK/);
  });

  it('010 eski doktor ve randevuları ücreti belirtilmemiş sayar, geçersiz ücreti reddeder', () => {
    const database = openMemoryDatabase();
    openDatabases.add(database);
    applyMigrations(database, loadMigrations().slice(0, 9));
    database.exec(`
      INSERT INTO users (id, webauthn_user_id, username, email, role, created_at, updated_at) VALUES
        (1, 'p', 'patient', 'patient@example.test', 'patient', 1, 1), (2, 'd', 'doctor', 'doctor@example.test', 'doctor', 1, 1);
      INSERT INTO appointments (id, patient_id, doctor_id, starts_at, status, created_at, updated_at, visit_reason) VALUES
        (4, 1, 2, 1800000, 'completed', 1, 2, 'Demo'), (6, 1, 2, 3600000, 'scheduled', 1, 3, NULL);
    `);
    const read = (table) => database.prepare(`SELECT * FROM ${table} ORDER BY id`).all();
    const before = [read('users'), read('appointments')];
    applyMigrations(database, loadMigrations().slice(0, 10));

    assert.deepEqual(read('users'), before[0].map((row) => ({ ...row, consultation_fee: null })));
    assert.deepEqual(read('appointments'), before[1].map((row) => ({ ...row, fee: null, paid_at: null })));
    assert.equal(database.pragma('integrity_check', { simple: true }), 'ok');
    assert.deepEqual(database.pragma('foreign_key_check'), []);
    const doctorFee = database.prepare('UPDATE users SET consultation_fee = ? WHERE id = ?');
    for (const fee of [-1, 100001, 1.5, 'x']) {
      assert.throws(() => doctorFee.run(fee, 2), /CHECK/);
      assert.throws(() => database.prepare('UPDATE appointments SET fee = ? WHERE id = 4').run(fee), /CHECK/);
    }
    assert.throws(() => doctorFee.run(5, 1), /CHECK/);
    assert.throws(() => database.prepare('UPDATE appointments SET paid_at = 1 WHERE id = 4').run(), /CHECK/);
    database.prepare('UPDATE appointments SET fee = 5, paid_at = 1 WHERE id = 4').run();
  });

  it('011 eski randevulara hareket veya bildirim uydurmaz, geçersiz hareketi reddeder', () => {
    const database = openMemoryDatabase();
    openDatabases.add(database);
    applyMigrations(database, loadMigrations().slice(0, 10));
    database.exec(`
      INSERT INTO users (id, webauthn_user_id, username, email, role, created_at, updated_at) VALUES
        (1, 'p', 'patient', 'patient@example.test', 'patient', 1, 1), (2, 'd', 'doctor', 'doctor@example.test', 'doctor', 1, 1);
      INSERT INTO appointments (id, patient_id, doctor_id, starts_at, status, created_at, updated_at, fee, paid_at) VALUES
        (4, 1, 2, 1800000, 'completed', 1, 2, 5, 3), (6, 1, 2, 3600000, 'scheduled', 1, 3, NULL, NULL);
    `);
    const read = () => ['users', 'appointments'].map((table) => database.prepare(`SELECT * FROM ${table}`).all());
    const before = read();
    applyMigrations(database, loadMigrations().slice(0, 11));

    assert.deepEqual(read(), before);
    for (const table of ['appointment_events', 'notifications']) {
      assert.equal(database.prepare(`SELECT count(*) FROM ${table}`).pluck().get(), 0);
    }
    assert.equal(database.pragma('integrity_check', { simple: true }), 'ok');
    assert.deepEqual(database.pragma('foreign_key_check'), []);
    const insert = database.prepare(`INSERT INTO appointment_events
      (appointment_id, event_type, actor, starts_at, previous_starts_at, created_at) VALUES (?, ?, ?, 1800000, ?, 1)`);
    for (const values of [[4, 'OTHER', 'doctor', null], [4, 'REJECTED', 'patient', null], [4, 'PAID', 'system', null],
      [4, 'RESCHEDULED', 'doctor', null], [4, 'APPROVED', 'doctor', 1800000]]) {
      assert.throws(() => insert.run(...values), /CHECK/);
    }
    assert.throws(() => insert.run(99, 'PAID', 'doctor', null), /FOREIGN KEY/);
    insert.run(4, 'COMPLETED', 'doctor', null);
    const notify = database.prepare('INSERT INTO notifications (user_id, event_id) VALUES (?, 1)');
    notify.run(1);
    assert.throws(() => notify.run(2), /UNIQUE/);
  });

  it('012 eski kayıtları korur, not tablosunu boş ekler ve geçersiz notu reddeder', () => {
    const database = openMemoryDatabase();
    openDatabases.add(database);
    applyMigrations(database, loadMigrations().slice(0, 11));
    database.exec(`
      INSERT INTO users (id, webauthn_user_id, username, email, role, created_at, updated_at) VALUES
        (1, 'p', 'patient', 'patient@example.test', 'patient', 1, 1), (2, 'd', 'doctor', 'doctor@example.test', 'doctor', 1, 1);
      INSERT INTO appointments (id, patient_id, doctor_id, starts_at, status, created_at, updated_at) VALUES (4, 1, 2, 1800000, 'completed', 1, 2);
      INSERT INTO appointment_events (id, appointment_id, event_type, actor, starts_at, created_at) VALUES (3, 4, 'COMPLETED', 'doctor', 1800000, 2);
      INSERT INTO notifications (id, user_id, event_id) VALUES (5, 1, 3);
    `);
    const read = () => ['users', 'appointments', 'appointment_events', 'notifications']
      .map((table) => database.prepare(`SELECT * FROM ${table}`).all());
    const before = read();
    applyMigrations(database, loadMigrations().slice(0, 12));

    assert.deepEqual(read(), before);
    assert.equal(database.prepare('SELECT count(*) FROM doctor_notes').pluck().get(), 0);
    assert.equal(database.pragma('integrity_check', { simple: true }), 'ok');
    assert.deepEqual(database.pragma('foreign_key_check'), []);
    const insert = database.prepare('INSERT INTO doctor_notes VALUES (?, ?, 1)');
    for (const note of [null, '', '  ', 'a'.repeat(501)]) assert.throws(() => insert.run(4, note), /CHECK|NOT NULL/);
    assert.throws(() => insert.run(99, 'Demo'), /FOREIGN KEY/);
    insert.run(4, 'a'.repeat(500));
  });

  it('013 eski bildirimleri ve kayıtları korur, yeni tabloları boş ekler ve kuralları denetler', () => {
    const database = openMemoryDatabase();
    openDatabases.add(database);
    applyMigrations(database, loadMigrations().slice(0, 12));
    database.exec(`
      INSERT INTO users (id, webauthn_user_id, username, email, role, created_at, updated_at) VALUES
        (1, 'p', 'patient', 'patient@example.test', 'patient', 1, 1), (2, 'd', 'doctor', 'doctor@example.test', 'doctor', 1, 1);
      INSERT INTO appointments (id, patient_id, doctor_id, starts_at, status, created_at, updated_at) VALUES (4, 1, 2, 1800000, 'completed', 1, 2);
      INSERT INTO appointment_events (id, appointment_id, event_type, actor, starts_at, created_at) VALUES
        (3, 4, 'REQUESTED', 'patient', 1800000, 2), (7, 4, 'APPROVED', 'doctor', 1800000, 2);
      INSERT INTO notifications (id, user_id, event_id, read_at) VALUES (5, 2, 3, 9), (8, 1, 7, NULL);
      INSERT INTO doctor_notes VALUES (4, 'Demo', 1);
    `);
    const read = (table) => database.prepare(`SELECT * FROM ${table}`).all();
    const kept = ['appointments', 'appointment_events', 'doctor_notes'];
    const before = [...kept, 'users', 'notifications'].map(read);
    applyMigrations(database, loadMigrations().slice(0, 13));

    assert.deepEqual(kept.map(read), before.slice(0, 3));
    assert.deepEqual(read('users'), before[3].map((row) => ({ ...row, experience_years: null, bio: null })));
    assert.deepEqual(read('notifications'), before[4].map((row) => ({ ...row, doctor_id: null, open_date: null, created_at: null })));
    for (const table of ['favorites', 'waitlist', 'ratings']) assert.equal(read(table).length, 0);
    assert.equal(database.pragma('integrity_check', { simple: true }), 'ok');
    assert.deepEqual(database.pragma('foreign_key_check'), []);
    for (const sql of [
      'INSERT INTO ratings VALUES (4, 0, 1)', 'INSERT INTO ratings VALUES (4, 6, 1)', 'INSERT INTO ratings VALUES (4, 2.5, 1)',
      'UPDATE users SET experience_years = 61 WHERE id = 2', 'UPDATE users SET experience_years = 5 WHERE id = 1',
      "UPDATE users SET bio = 'x' WHERE id = 1", "UPDATE users SET bio = ' ' WHERE id = 2",
      'INSERT INTO favorites VALUES (1, 1)', "INSERT INTO waitlist VALUES (1, 1, 2, '11.06.2030', 1)",
      'INSERT INTO notifications (user_id) VALUES (1)', 'INSERT INTO notifications (user_id, event_id, doctor_id) VALUES (1, 3, 2)',
    ]) assert.throws(() => database.exec(sql), /CHECK/, sql);
    assert.throws(() => database.exec('INSERT INTO notifications (user_id, event_id) VALUES (1, 3)'), /UNIQUE/);
  });

  it('014 eski randevu, hareket, bildirim, not ve puanları korur, yeni kuralları denetler', () => {
    const database = openMemoryDatabase();
    openDatabases.add(database);
    applyMigrations(database, loadMigrations().slice(0, 13));
    database.exec(`
      INSERT INTO users (id, webauthn_user_id, username, email, role, created_at, updated_at) VALUES
        (1, 'p', 'patient', 'patient@example.test', 'patient', 1, 1), (2, 'd', 'doctor', 'doctor@example.test', 'doctor', 1, 1);
      INSERT INTO appointments (id, patient_id, doctor_id, starts_at, status, created_at, updated_at, previous_starts_at,
        closed_by, reason, visit_reason, fee, paid_at) VALUES
        (4, 1, 2, 1800000, 'completed', 1, 2, 3600000, NULL, NULL, 'Demo', 500, 9),
        (6, 1, 2, 3600000, 'cancelled', 1, 2, NULL, 'doctor', 'Demo', NULL, NULL, NULL),
        (9, 1, 2, 5400000, 'pending', 1, 2, NULL, NULL, NULL, NULL, 0, NULL);
      INSERT INTO appointment_events VALUES (3, 4, 'REQUESTED', 'patient', 3600000, NULL, 2), (7, 4, 'RESCHEDULED', 'doctor', 1800000, 3600000, 2);
      INSERT INTO notifications (id, user_id, event_id, read_at) VALUES (5, 2, 3, 9), (8, 1, 7, NULL);
      INSERT INTO notifications (id, user_id, doctor_id, open_date, created_at) VALUES (11, 1, 2, '2030-06-11', 4);
      INSERT INTO doctor_notes VALUES (4, 'Demo', 1);
      INSERT INTO ratings VALUES (4, 5, 1);
      INSERT INTO security_events (id, user_id, event_type, success, created_at) VALUES (12, 1, 'LOGIN_SUCCESS', 1, 1);
    `);
    const read = (table) => database.prepare(`SELECT * FROM ${table} ORDER BY 1`).all();
    const kept = ['appointment_events', 'doctor_notes', 'ratings', 'users', 'security_events'];
    const before = Object.fromEntries([...kept, 'appointments', 'notifications'].map((table) => [table, read(table)]));
    applyMigrations(database, loadMigrations().slice(0, 14));

    for (const table of kept) assert.deepEqual(read(table), before[table], table);
    assert.deepEqual(read('appointments'), before.appointments.map((row) => ({ ...row, visit_type: null })));
    assert.deepEqual(read('notifications'), before.notifications.map((row) => ({
      ...row, appointment_id: null, starts_at: null, security_event_id: null,
    })));
    assert.equal(database.pragma('integrity_check', { simple: true }), 'ok');
    assert.deepEqual(database.pragma('foreign_key_check'), []);
    assert.equal(database.prepare("SELECT count(*) FROM sqlite_master WHERE sql LIKE '%previous_appointments%' OR sql LIKE '%previous_events%'").pluck().get(), 0);
    const reminder = "INSERT INTO notifications (user_id, appointment_id, open_date, starts_at, created_at) VALUES (1, 9, '1970-01-01', 5400000, 1)";
    database.exec(reminder);
    for (const [sql, message] of [
      ["UPDATE appointments SET visit_type = 'x' WHERE id = 4", /CHECK/],
      ["UPDATE appointments SET status = 'no_show' WHERE id = 4", /CHECK/],
      ['INSERT INTO notifications (user_id) VALUES (1)', /CHECK/],
      ['INSERT INTO notifications (user_id, event_id, security_event_id) VALUES (1, 3, 12)', /CHECK/],
      ['INSERT INTO notifications (user_id, appointment_id) VALUES (1, 9)', /CHECK/],
      ["INSERT INTO appointment_events (appointment_id, event_type, actor, starts_at, created_at) VALUES (9, 'NO_SHOW', 'patient', 1, 1)", /CHECK/],
      [reminder, /UNIQUE/],
      ["INSERT INTO appointments (patient_id, doctor_id, starts_at, created_at, updated_at) VALUES (1, 2, 5400000, 1, 1)", /UNIQUE/],
      ['DELETE FROM appointments WHERE id = 9', /FOREIGN KEY/],
    ]) assert.throws(() => database.exec(sql), message, sql);
  });

  it('015 olayları ve bağlı bildirimleri korur, avatar rengini denetler', () => {
    const database = openMemoryDatabase();
    openDatabases.add(database);
    applyMigrations(database, loadMigrations().slice(0, 14));
    database.exec(`
      INSERT INTO users (id, webauthn_user_id, username, email, role, created_at, updated_at) VALUES
        (1, 'p', 'patient', 'patient@example.test', 'patient', 1, 1), (2, 'd', 'doctor', 'doctor@example.test', 'doctor', 1, 1);
      INSERT INTO security_events (id, user_id, event_type, success, created_at) VALUES
        (4, 1, 'LOGIN_SUCCESS', 1, 1), (7, NULL, 'LOGIN_FAILED', 0, 2), (9, 2, 'PASSKEY_ADDED', 1, 3);
      INSERT INTO appointments (id, patient_id, doctor_id, starts_at, status, created_at, updated_at) VALUES (3, 1, 2, 1800000, 'scheduled', 1, 2);
      INSERT INTO appointment_events VALUES (2, 3, 'REQUESTED', 'patient', 1800000, NULL, 2);
      INSERT INTO notifications (id, user_id, security_event_id, read_at) VALUES (5, 1, 4, 8), (6, 2, 9, NULL);
      INSERT INTO notifications (id, user_id, event_id) VALUES (8, 2, 2);
      INSERT INTO notifications (id, user_id, doctor_id, open_date, created_at) VALUES (11, 1, 2, '2030-06-11', 4);
      INSERT INTO notifications (id, user_id, appointment_id, open_date, starts_at, created_at) VALUES (12, 1, 3, '1970-01-01', 1800000, 1);
    `);
    const read = (table) => database.prepare(`SELECT * FROM ${table} ORDER BY 1`).all();
    const tables = ['security_events', 'notifications', 'appointments', 'appointment_events'];
    const before = Object.fromEntries([...tables, 'users'].map((table) => [table, read(table)]));
    applyMigrations(database);

    for (const table of tables) assert.deepEqual(read(table), before[table], table);
    assert.deepEqual(read('users'), before.users.map((row) => ({ ...row, avatar_color: null })));
    assert.equal(database.pragma('integrity_check', { simple: true }), 'ok');
    assert.deepEqual(database.pragma('foreign_key_check'), []);
    assert.equal(database.prepare("SELECT count(*) FROM sqlite_master WHERE sql LIKE '%previous_security%' OR sql LIKE '%previous_not%'").pluck().get(), 0);
    database.exec("INSERT INTO security_events (user_id, event_type, success, created_at) VALUES (1, 'PROFILE_UPDATED', 1, 5)");
    database.exec("UPDATE users SET avatar_color = 'violet' WHERE id = 1");
    for (const sql of ["UPDATE users SET avatar_color = 'url(x)' WHERE id = 1",
      "INSERT INTO security_events (user_id, event_type, success, created_at) VALUES (1, 'PROFILE_UPDATED', 0, 5)",
      'INSERT INTO notifications (user_id) VALUES (1)']) assert.throws(() => database.exec(sql), /CHECK/, sql);
    database.exec('DELETE FROM security_events WHERE id = 4');
    assert.equal(database.prepare('SELECT count(*) FROM notifications WHERE id = 5').pluck().get(), 0);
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