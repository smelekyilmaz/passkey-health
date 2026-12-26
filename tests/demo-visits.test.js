import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../src/database/connection.js';
import { cleanDemoVisits, demoPatients, seedDemoVisits } from '../src/database/demoVisits.js';
import { applyMigrations } from '../src/database/migrate.js';
import { AppointmentEventRepository } from '../src/database/repositories/appointmentEvent.repository.js';
import { PasskeyRepository } from '../src/database/repositories/passkey.repository.js';
import { UserRepository } from '../src/database/repositories/user.repository.js';
import { AppointmentService } from '../src/services/appointment.service.js';
import { addDays, bookableSlots, bookingClosure, clinicClosure, clinicDate, daySlots } from '../src/services/clinicCalendar.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (text) => Date.parse(text + '+03:00');
const saturday = at('2026-12-26T12:00:00');
const monday = '2026-12-28';
const tables = [
  'users', 'passkeys', 'appointments', 'appointment_events', 'notifications', 'ratings', 'doctor_notes',
  'favorites', 'waitlist', 'doctor_blocks', 'security_events', 'doctor_invites',
];

function snapshot(database) {
  return Object.fromEntries(tables.map((table) => [table, database.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all()]));
}

function addDoctor(database, username = 'ece', fee = 750) {
  const { id } = new UserRepository(database).createUser({ username, email: username + '@example.test' });
  database.prepare("UPDATE users SET role = 'doctor', consultation_fee = ? WHERE id = ?").run(fee, id);
  return id;
}

function setup(t, fee) {
  const database = openDatabase({ databasePath: ':memory:' });
  applyMigrations(database);
  t.after(() => database.close());
  return { database, doctorId: addDoctor(database, 'ece', fee) };
}

function addVisit(database, patientId, doctorId, startsAt, status = 'scheduled') {
  const { lastInsertRowid: id } = database.prepare(`
    INSERT INTO appointments (patient_id, doctor_id, starts_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 0)
  `).run(patientId, doctorId, startsAt, status);
  new AppointmentEventRepository(database).record({
    type: 'REQUESTED', actor: 'patient', appointmentId: id, startsAt, now: 0, notify: doctorId,
  });
  return id;
}

function addRealPatient(database) {
  const { id } = new UserRepository(database).createUser({ username: 'gercek', email: 'gercek@example.test' });
  new PasskeyRepository(database).createPasskey({
    userId: id, name: 'Demo', credentialId: 'demo', publicKey: new Uint8Array([1]),
  });
  return id;
}

function assertHealthy(database) {
  assert.equal(database.pragma('integrity_check', { simple: true }), 'ok');
  assert.deepEqual(database.pragma('foreign_key_check'), []);
}

const expectedEvents = {
  pending: [['REQUESTED']],
  scheduled: [['REQUESTED', 'APPROVED']],
  rejected: [['REQUESTED', 'REJECTED']],
  no_show: [['REQUESTED', 'APPROVED', 'NO_SHOW']],
  cancelled: [['REQUESTED', 'APPROVED', 'CANCELLED']],
  completed: [['REQUESTED', 'APPROVED', 'COMPLETED'], ['REQUESTED', 'APPROVED', 'COMPLETED', 'PAID']],
};

for (const [label, now, nextDay] of [
  ['hafta içi', at('2026-12-23T10:15:00'), '2026-12-24'],
  ['cumartesi', saturday, monday],
  ['pazar gece yarısından sonra', at('2026-12-27T00:05:00'), monday],
  ['tatilden önceki gün', at('2026-12-31T18:00:00'), '2027-01-04'],
  ['bugün', Date.now(), null],
]) {
  it(`örnek veri klinik kurallarına ve hareket sırasına uyar: ${label}`, (t) => {
    const { database, doctorId } = setup(t);
    const { added, nextDay: nextTimes, ...counts } = seedDemoVisits(database, ' ECE ', now);
    assert.equal(added, true);
    assert.deepEqual(counts, {
      patients: 5, completed: 14, cancelled: 2, rejected: 1, no_show: 1, scheduled: 8, pending: 3, paid: 10, ratings: 5,
    });
    const visits = database.prepare('SELECT * FROM appointments').all();
    assert.equal(visits.length, 29);
    assert.equal(new Set(visits.map((visit) => visit.starts_at)).size, 29);

    const today = clinicDate(now);
    const events = database.prepare('SELECT * FROM appointment_events WHERE appointment_id = ? ORDER BY id');
    for (const visit of visits) {
      const date = clinicDate(visit.starts_at);
      assert.equal(visit.doctor_id, doctorId);
      assert.equal(visit.fee, 750);
      assert.match(visit.visit_reason, /\(kurgusal\)$/);
      assert.ok(bookableSlots(date).includes(visit.starts_at));
      assert.ok(['first', 'control'].includes(visit.visit_type));
      assert.equal(clinicClosure(date), null);
      const active = ['pending', 'scheduled'].includes(visit.status);
      assert.equal(visit.starts_at > now, active);
      if (active) assert.equal(bookingClosure(date, now), null);
      else assert.ok(date >= addDays(today, -42) && date < today);

      const history = events.all(visit.id);
      const types = history.map((event) => event.event_type);
      assert.ok(expectedEvents[visit.status].some((expected) => expected.join() === types.join()));
      assert.equal(types.includes('PAID'), visit.paid_at !== null);
      assert.equal(history[0].created_at, visit.created_at);
      assert.equal(history.at(-1).created_at, visit.updated_at);
      for (const [index, event] of history.entries()) {
        assert.ok(event.created_at < now && (index === 0 || event.created_at > history[index - 1].created_at));
        assert.equal(event.created_at > visit.starts_at, ['COMPLETED', 'NO_SHOW', 'PAID'].includes(event.event_type));
      }
    }

    const next = nextDay ?? clinicDate(nextTimes[0]);
    const slots = daySlots(next);
    assert.deepEqual(nextTimes.slice(0, 2), slots.slice(0, 2));
    assert.deepEqual(visits.filter((visit) => clinicDate(visit.starts_at) === next).map((visit) => visit.starts_at), nextTimes);
    assert.equal(nextTimes.length, 4);
    assert.equal(visits.filter((visit) => visit.starts_at > slots.at(-1)).length, 7);

    assert.equal(database.prepare(`
      SELECT count(*) FROM ratings r JOIN appointments a ON a.id = r.appointment_id
      WHERE a.status = 'completed' AND r.updated_at > a.starts_at AND r.updated_at < ?
    `).pluck().get(now), 5);
    assert.deepEqual(database.prepare(`
      SELECT n.user_id, e.event_type, a.status, n.read_at FROM notifications n
      JOIN appointment_events e ON e.id = n.event_id JOIN appointments a ON a.id = e.appointment_id
    `).raw().all(), Array(3).fill([doctorId, 'REQUESTED', 'pending', null]));
    assert.equal(database.prepare('SELECT count(*) FROM doctor_notes').pluck().get(), 0);
    assert.equal(database.prepare('SELECT count(*) FROM passkeys').pluck().get(), 0);
    assert.deepEqual(database.prepare("SELECT username, email FROM users WHERE role = 'patient'").all(),
      demoPatients.map(({ username, email }) => ({ username, email })));
    assertHealthy(database);
  });
}

it('tekrar çalışınca kopya oluşmaz, başka doktor için de kayıt eklenmez', (t) => {
  const { database } = setup(t);
  addDoctor(database, 'ikinci');
  seedDemoVisits(database, 'ece', saturday);
  const before = snapshot(database);
  assert.deepEqual(seedDemoVisits(database, 'ece', saturday), { added: false });
  assert.deepEqual(seedDemoVisits(database, 'ikinci', saturday + 7 * 86400000), { added: false });
  assert.deepEqual(snapshot(database), before);
});

it('gerçek kayıtlar değişmez, dolu ve kapalı saat atlanır, temizleme veritabanını ilk hâline döndürür', (t) => {
  const { database, doctorId } = setup(t);
  const patientId = addRealPatient(database);
  const [nine, halfPast, ten, halfPastTen] = daySlots(monday);
  addVisit(database, patientId, doctorId, nine);
  const past = addVisit(database, patientId, doctorId, daySlots('2026-12-21')[0], 'completed');
  database.prepare('INSERT INTO ratings VALUES (?, 3, 1)').run(past);
  database.prepare("INSERT INTO doctor_notes VALUES (?, 'Not', 1)").run(past);
  database.prepare('INSERT INTO favorites VALUES (?, ?)').run(patientId, doctorId);
  database.prepare('INSERT INTO waitlist (patient_id, doctor_id, date, created_at) VALUES (?, ?, ?, 1)')
    .run(patientId, doctorId, monday);
  database.prepare('INSERT INTO doctor_blocks VALUES (?, ?, 1)').run(doctorId, halfPast);
  for (const time of daySlots('2026-12-29')) {
    database.prepare('INSERT INTO doctor_blocks VALUES (?, ?, 1)').run(doctorId, time);
  }
  const before = snapshot(database);

  const { nextDay } = seedDemoVisits(database, 'ece', saturday);
  assert.deepEqual(nextDay.slice(0, 2), [ten, halfPastTen]);
  const after = snapshot(database);
  for (const table of tables) {
    assert.deepEqual(after[table].filter((row) => before[table].some((old) => JSON.stringify(old) === JSON.stringify(row))),
      before[table], table);
  }
  assert.equal(database.prepare(`
    SELECT count(*) FROM appointments a JOIN doctor_blocks b ON b.doctor_id = a.doctor_id AND b.starts_at = a.starts_at
  `).pluck().get(), 0);

  // Sunum sırasında kurgusal randevuya yazılan kayıtlar da temizlenir.
  const pending = database.prepare("SELECT id FROM appointments WHERE status = 'pending'").pluck().get();
  t.mock.timers.enable({ apis: ['Date'], now: saturday });
  new AppointmentService(database).transition(doctorId, 'doctor', pending, 'approve');
  const demoId = new UserRepository(database).findUserByUsername(demoPatients[0].username).id;
  database.prepare("INSERT INTO doctor_notes VALUES (?, 'Not', 1)").run(pending);
  database.prepare('INSERT INTO favorites VALUES (?, ?)').run(demoId, doctorId);
  database.prepare("INSERT INTO waitlist (patient_id, doctor_id, date, created_at) VALUES (?, ?, '2027-01-05', 1)")
    .run(demoId, doctorId);

  assert.deepEqual(cleanDemoVisits(database), { appointments: 29, patients: 5 });
  assert.deepEqual(snapshot(database), before);
  assertHealthy(database);
  assert.deepEqual(cleanDemoVisits(database), { appointments: 0, patients: 0 });
  assert.deepEqual(snapshot(database), before);
  assert.equal(seedDemoVisits(database, 'ece', saturday).added, true);
});

it('uygun olmayan doktor, eksik ücret veya dolu günde hiçbir kayıt yazılmaz', (t) => {
  const { database, doctorId } = setup(t, null);
  addRealPatient(database);
  const refuse = (username, message) => {
    const before = snapshot(database);
    assert.throws(() => seedDemoVisits(database, username, saturday), message);
    assert.deepEqual(snapshot(database), before);
  };
  refuse('ece', /Önce doktor hesabıyla.*ücreti girin/);
  refuse('yok', /doktor bulunamadı/);
  refuse('gercek', /doktor bulunamadı/);
  database.prepare("UPDATE users SET consultation_fee = 750, approval_mode = 'auto' WHERE id = ?").run(doctorId);
  refuse('ece', /elle onaylayan/);
  database.prepare("UPDATE users SET approval_mode = 'manual' WHERE id = ?").run(doctorId);
  for (const time of bookableSlots(monday).slice(3)) {
    database.prepare('INSERT INTO doctor_blocks VALUES (?, ?, 1)').run(doctorId, time);
  }
  refuse('ece', /2026-12-28.*4 boş saat yok/);
  database.exec('DELETE FROM doctor_blocks');
  database.exec("CREATE TRIGGER stop_seed BEFORE INSERT ON ratings BEGIN SELECT RAISE(ABORT, 'durduruldu'); END");
  refuse('ece', /durduruldu/);
});

it('ücretsiz doktorda ödeme işareti yazılmaz', (t) => {
  const { database } = setup(t, 0);
  const { completed, paid } = seedDemoVisits(database, 'ece', saturday);
  assert.deepEqual({ completed, paid }, { completed: 14, paid: 0 });
});

it('aynı adı kullanan Passkey sahibi hesap değiştirilmez ve silinmez', (t) => {
  const { database } = setup(t);
  const { id } = new UserRepository(database).createUser(demoPatients[0]);
  new PasskeyRepository(database).createPasskey({
    userId: id, name: 'Demo', credentialId: 'demo', publicKey: new Uint8Array([1]),
  });
  const before = snapshot(database);
  assert.throws(() => seedDemoVisits(database, 'ece', saturday), /başka bir hesapta/);
  assert.deepEqual(cleanDemoVisits(database), { appointments: 0, patients: 0 });
  assert.deepEqual(snapshot(database), before);
});

it('komutlar yerelde çalışır, üretimde ikisi de yazmadan durur', (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'passkey-visits-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const databasePath = path.join(directory, 'demo.sqlite');
  const run = (args, extra = {}) => spawnSync(process.execPath, ['scripts/demo-visits.js', ...args], {
    cwd: root, encoding: 'utf8',
    env: {
      ...process.env, NODE_ENV: 'development', HOST: 'localhost', RP_ID: 'localhost',
      EXPECTED_ORIGIN: 'http://localhost:3000', DATABASE_PATH: databasePath, ...extra,
    },
  });
  assert.match(run(['ece']).stderr, /db:migrate/);
  const database = openDatabase({ databasePath });
  t.after(() => database.close());
  applyMigrations(database);
  addDoctor(database);
  const production = { NODE_ENV: 'production', EXPECTED_ORIGIN: 'https://example.test' };
  const refuse = (args, message, extra) => {
    const before = snapshot(database);
    const { status, stderr } = run(args, extra);
    assert.equal(status, 1);
    assert.match(stderr, message);
    assert.deepEqual(snapshot(database), before);
  };

  refuse(['ece'], /yalnızca yerel geliştirme/, production);
  refuse([], /kullanıcı adını yazın/);
  assert.match(run(['ece']).stdout, /5 hasta[^]*14 tamamlanmış[^]*1 gelmedi[^]*8 planlanmış, 3 onay bekleyen[^]*09:00, 09:30/);
  assert.match(run(['ece']).stdout, /zaten var/);
  refuse(['--clean'], /yalnızca yerel geliştirme/, production);
  assert.match(run(['--clean']).stdout, /5 kurgusal hasta, 29 randevu/);
  assert.equal(database.prepare('SELECT count(*) FROM users').pluck().get(), 1);
});
