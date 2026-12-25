import assert from 'node:assert/strict';
import { it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/database/connection.js';
import { applyMigrations } from '../src/database/migrate.js';
import { UserRepository } from '../src/database/repositories/user.repository.js';
import { PasskeyRepository } from '../src/database/repositories/passkey.repository.js';
import { SecurityEventRepository } from '../src/database/repositories/securityEvent.repository.js';
import { config } from '../src/config/env.js';
import { AuthenticationService } from '../src/services/authentication.service.js';
import { AppointmentService } from '../src/services/appointment.service.js';
import { seedDemoDoctors } from '../src/database/demoDoctors.js';
import { ChallengeService } from '../src/services/challenge.service.js';

const base = '/api/appointments';
const origin = config.expectedOrigin;
const date = '2030-06-10';
const startsAt = Date.parse(date + 'T09:00:00+03:00');

async function setup(t) {
  t.mock.timers.enable({ apis: ['Date'], now: startsAt - 60000 });
  const database = openDatabase({ databasePath: ':memory:' });
  applyMigrations(database);
  const users = new UserRepository(database);
  const keys = new PasskeyRepository(database);
  const challengeService = new ChallengeService();
  const authenticationService = new AuthenticationService({
    database, userRepository: users, passkeyRepository: keys, challengeService,
    securityEventRepository: new SecurityEventRepository(database),
    webauthn: {
      verifyAuthentication: async () => ({
        verified: true, authenticationInfo: { userVerified: true, newCounter: 0 },
      }),
    },
  });
  const app = createApp({ database, authenticationService, authenticationChallengeService: challengeService });
  t.after(() => {
    challengeService.close();
    app.locals.challengeService.close();
    database.close();
  });

  async function login(username, role) {
    const user = users.createUser({ username, email: username + '@example.test' });
    if (role === 'doctor') {
      database.prepare("UPDATE users SET role = 'doctor', specialty = ? WHERE id = ?").run('Göz', user.id);
    }
    keys.createPasskey({
      userId: user.id, name: 'Demo', credentialId: username, publicKey: new Uint8Array([1]),
    });
    const agent = request.agent(app);
    const { body } = await agent.post('/api/auth/login/options').set('Origin', origin).send({}).expect(200);
    await agent.post('/api/auth/login/verify').set('Origin', origin)
      .set('X-Authentication-CSRF', body.csrfToken)
      .send({ flowId: body.flowId, response: { id: username, response: { userHandle: user.webAuthnUserId } } })
      .expect(200);
    const profile = await agent.get('/api/auth/profile').expect(200);
    const write = (method, path, data) => agent[method](base + path).set('Origin', origin)
      .set('X-CSRF-Token', profile.body.csrfToken).send(data);
    return {
      id: user.id,
      get: (path = '') => agent.get(base + path),
      book: (data = {}) => write('post', '', { doctorId: doctor.id, startsAt, ...data }),
      change: (id, action) => write('patch', '/' + id + '/' + action, {}),
    };
  }
  const doctor = await login('doctor', 'doctor');
  const patient = await login('patient', 'patient');
  return { app, patient, doctor, database, login };
}

it('oturumsuz isteklerde liste, müsaitlik, kayıt ve durum değişimi kapalıdır', async (t) => {
  const { app } = await setup(t);
  for (const path of ['', '/doctors', '/availability']) await request(app).get(base + path).expect(401);
  await request(app).post(base).send({}).expect(401);
  await request(app).patch(base + '/1/cancel').send({}).expect(401);
});

it('doktor ve uzmanlık listesi yalnızca gerekli alanları döndürür', async (t) => {
  const { patient, doctor } = await setup(t);
  const { body } = await patient.get('/doctors').expect('Cache-Control', 'no-store').expect(200);
  assert.deepEqual(body, { today: date, doctors: [{ id: doctor.id, name: 'doctor', specialty: 'Göz', nextSlot: startsAt }] });
});

it('hasta randevu oluşturur, istemci kimliği, rol ve durum yok sayılır', async (t) => {
  const { patient, doctor, database } = await setup(t);
  const { body } = await patient.book({ patientId: 99, userId: 99, role: 'doctor', status: 'completed' }).expect(201);
  assert.deepEqual(body, { id: 1, startsAt, status: 'scheduled' });
  const row = database.prepare('SELECT * FROM appointments').get();
  assert.equal(row.patient_id, patient.id);
  assert.equal(row.doctor_id, doctor.id);
  assert.equal(row.created_at, row.updated_at);
  assert.equal(row.created_at, Date.now());
});

it('olmayan doktor, hasta ID ve SQL ifadeleri reddedilir', async (t) => {
  const { patient } = await setup(t);
  for (const doctorId of [patient.id, 999, '1 OR 1=1', 1.5, null]) await patient.book({ doctorId }).expect(400);
  await patient.change('1 OR 1=1', 'cancel').expect(400);
  await patient.get('/availability?doctorId=1%20OR%201&date=' + date).expect(400);
});

it('geçmiş, geçersiz tarih, mesai dışı saat ve aralık dışı dakika reddedilir', async (t) => {
  const { patient, doctor } = await setup(t);
  for (const value of [startsAt - 86400000, startsAt + 1, startsAt + 8 * 3600000, null, '2030-06-10', 1e16]) {
    await patient.book({ startsAt: value }).expect(400);
  }
  await patient.get('/availability?doctorId=' + doctor.id + '&date=2030-02-30').expect(400);
  t.mock.timers.setTime(startsAt);
  await patient.book().expect(400);
});

function savedAppointments(database) {
  return database.prepare(`
    SELECT patient_id AS patient, doctor_id AS doctor, starts_at AS startsAt, status
    FROM appointments ORDER BY id
  `).all();
}

it('aynı doktor ve saat doluysa başka hasta reddedilir, farklı doktordan alabilir', async (t) => {
  const { patient, doctor, login, database } = await setup(t);
  const second = await login('second', 'doctor');
  const other = await login('other', 'patient');
  await patient.book().expect(201);
  const { body } = await other.book().expect(409);
  assert.equal(body.message, 'Bu saat artık dolu. Başka bir saat seçin.');
  await other.book({ doctorId: second.id }).expect(201);
  assert.deepEqual(savedAppointments(database), [
    { patient: patient.id, doctor: doctor.id, startsAt, status: 'scheduled' },
    { patient: other.id, doctor: second.id, startsAt, status: 'scheduled' },
  ]);
});

it('hasta aynı saate ikinci doktordan randevu alamaz, farklı saate alabilir', async (t) => {
  const { patient, doctor, login, database } = await setup(t);
  const second = await login('second', 'doctor');
  const first = { patient: patient.id, doctor: doctor.id, startsAt, status: 'scheduled' };
  await patient.book().expect(201);
  const { body } = await patient.book({ doctorId: second.id }).expect(409);
  assert.equal(body.message, 'Bu saatte başka bir randevunuz var.');
  assert.deepEqual(savedAppointments(database), [first]);

  const later = startsAt + 30 * 60 * 1000;
  await patient.book({ doctorId: second.id, startsAt: later }).expect(201);
  assert.deepEqual(savedAppointments(database), [first, { ...first, doctor: second.id, startsAt: later }]);
});

it('hasta iptalden sonra aynı saati başka doktordan alabilir', async (t) => {
  const { patient, doctor, login, database } = await setup(t);
  const second = await login('second', 'doctor');
  const { body } = await patient.book().expect(201);
  await patient.change(body.id, 'cancel').expect(204);
  await patient.book({ doctorId: second.id }).expect(201);
  assert.deepEqual(savedAppointments(database), [
    { patient: patient.id, doctor: doctor.id, startsAt, status: 'cancelled' },
    { patient: patient.id, doctor: second.id, startsAt, status: 'scheduled' },
  ]);
});

it('hastanın aynı saate iki doktora eş zamanlı isteğinden yalnızca biri kaydedilir', async (t) => {
  const { patient, login, database } = await setup(t);
  const second = await login('second', 'doctor');
  const results = await Promise.all([patient.book(), patient.book({ doctorId: second.id })]);
  assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
  assert.equal(savedAppointments(database).length, 1);
});

it('eş zamanlı iki hastadan yalnızca biri aynı saati alır', async (t) => {
  const { patient, login, database } = await setup(t);
  const other = await login('other', 'patient');
  const results = await Promise.all([patient.book(), other.book()]);
  assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
  assert.equal(database.prepare('SELECT count(*) AS n FROM appointments').get().n, 1);
  assert.equal(database.pragma('integrity_check', { simple: true }), 'ok');
  assert.deepEqual(database.pragma('foreign_key_check'), []);
});

it('hasta ve doktor yalnızca kendi randevularını görür, filtreyle sahiplik değişmez', async (t) => {
  const { patient, doctor, login } = await setup(t);
  const other = await login('other', 'patient');
  const second = await login('second', 'doctor');
  await patient.book().expect(201);
  const list = async (actor) => (await actor.get('?doctorId=1&patientId=2&role=doctor').expect(200)).body.appointments;
  assert.deepEqual(await list(other), []);
  assert.deepEqual(await list(second), []);
  const common = { id: 1, startsAt, status: 'scheduled', specialty: 'Göz' };
  assert.deepEqual(await list(patient), [{ ...common, doctor: 'doctor' }]);
  assert.deepEqual(await list(doctor), [{ ...common, patient: 'patient' }]);
});

it('başka hasta iptal edemez, başka doktor tamamlayamaz', async (t) => {
  const { patient, login } = await setup(t);
  const other = await login('other', 'patient');
  const second = await login('second', 'doctor');
  const { body } = await patient.book().expect(201);
  await other.change(body.id, 'cancel').expect(404);
  t.mock.timers.setTime(startsAt);
  await second.change(body.id, 'complete').expect(404);
  assert.equal((await patient.get()).body.appointments[0].status, 'scheduled');
});

it('rol sınırları hem okumada hem yazmada uygulanır', async (t) => {
  const { patient, doctor } = await setup(t);
  await doctor.get('/doctors').expect(403);
  await doctor.get('/availability').expect(403);
  await doctor.book().expect(403);
  await patient.book().expect(201);
  await doctor.change(1, 'cancel').expect(403);
  await patient.change(1, 'complete').expect(403);
});

it('hasta iptal ettiğinde saat yeniden açılır ve aynı saate kayıt alınabilir', async (t) => {
  const { patient, doctor } = await setup(t);
  const slots = async () => (await patient.get('/availability?doctorId=' + doctor.id + '&date=' + date)).body.slots;
  assert.equal((await slots()).length, 16);
  await patient.book().expect(201);
  assert.equal((await slots()).includes(startsAt), false);
  await patient.change(1, 'cancel').expect(204);
  assert.equal((await slots()).includes(startsAt), true);
  assert.equal((await doctor.get()).body.appointments[0].status, 'cancelled');
  await patient.book().expect(201);
});

it('yalnızca başlayan randevu tamamlanır ve hasta güncel durumu görür', async (t) => {
  const { patient, doctor, database } = await setup(t);
  await patient.book().expect(201);
  await doctor.change(1, 'complete').expect(409);
  t.mock.timers.setTime(startsAt);
  await patient.change(1, 'cancel').expect(409);
  await doctor.change(1, 'complete').expect(204);
  assert.equal(database.prepare('SELECT updated_at FROM appointments').get().updated_at, startsAt);
  assert.equal((await patient.get()).body.appointments[0].status, 'completed');
  await doctor.change(1, 'complete').expect(409);
  await patient.change(1, 'cancel').expect(409);
});

it('iptal edilen randevu tekrar iptal edilemez veya tamamlanamaz', async (t) => {
  const { patient, doctor } = await setup(t);
  await patient.book().expect(201);
  await patient.change(1, 'cancel').expect(204);
  await patient.change(1, 'cancel').expect(409);
  t.mock.timers.setTime(startsAt);
  await doctor.change(1, 'complete').expect(409);
});

it('CSRF ve origin doğrulaması bütün değişiklikleri korur', async (t) => {
  const { patient, doctor } = await setup(t);
  await patient.book().unset('X-CSRF-Token').expect(403);
  await patient.book().set('Origin', 'https://other.test').expect(403);
  await patient.book().expect(201);
  await patient.change(1, 'cancel').set('X-CSRF-Token', 'wrong').expect(403);
  await patient.change(1, 'cancel').unset('Origin').expect(403);
  t.mock.timers.setTime(startsAt);
  await doctor.change(1, 'complete').unset('X-CSRF-Token').expect(403);
  await doctor.change(1, 'complete').set('Sec-Fetch-Site', 'cross-site').expect(403);
  assert.equal((await patient.get()).body.appointments[0].status, 'scheduled');
});

it('en yakın uygun saat dolu saatleri, iptali, gün sonunu ve diğer doktorları hesaba katar', async (t) => {
  const { patient, doctor, login, database } = await setup(t);
  const second = await login('second', 'doctor');
  const next = async () => {
    const { doctors } = (await patient.get('/doctors').expect(200)).body;
    const slot = (id) => doctors.find((entry) => entry.id === id).nextSlot;
    return [slot(doctor.id), slot(second.id)];
  };
  const halfHour = 30 * 60 * 1000;
  const nextDay = startsAt + 24 * 60 * 60 * 1000;
  assert.deepEqual(await next(), [startsAt, startsAt]);

  await patient.book().expect(201);
  assert.deepEqual(await next(), [startsAt + halfHour, startsAt]);
  await patient.change(1, 'cancel').expect(204);
  assert.deepEqual(await next(), [startsAt, startsAt]);

  for (let index = 0; index < 16; index++) await patient.book({ startsAt: startsAt + index * halfHour }).expect(201);
  assert.deepEqual(await next(), [nextDay, startsAt]);
  await patient.book({ startsAt: nextDay }).expect(201);
  assert.deepEqual(await next(), [nextDay + halfHour, startsAt]);

  const { body } = await patient.get('/availability?doctorId=' + doctor.id + '&date=2030-06-11').expect(200);
  assert.equal(body.slots[0], nextDay + halfHour);
  assert.equal(body.allSlots.length, 16);
  assert.equal(body.allSlots[0], nextDay);

  // Oturum süresi dolduğu için gün sonu servis üzerinden denetlenir.
  t.mock.timers.setTime(startsAt + 15 * halfHour);
  assert.deepEqual(new AppointmentService(database).doctors().doctors.map((entry) => entry.nextSlot),
    [nextDay + halfHour, nextDay]);
  assert.equal(database.prepare("SELECT count(*) AS n FROM appointments WHERE status = 'scheduled'").get().n, 17);
});

it('en yakın saat hesabı doktor sayısından bağımsız sayıda sorgu yapar', async (t) => {
  const { patient, database } = await setup(t);
  const service = new AppointmentService(database);
  let calls = 0;
  for (const name of ['doctors', 'allBusy', 'busy', 'doctor']) {
    const { all, get } = service.repo[name];
    const statement = service.repo[name];
    service.repo[name] = {
      all: (...values) => { calls += 1; return all.apply(statement, values); },
      get: (...values) => { calls += 1; return get.apply(statement, values); },
    };
  }
  service.doctors();
  const before = calls;
  assert.equal(before, 2);
  seedDemoDoctors(database);
  assert.equal(service.doctors().doctors.length, 37);
  assert.equal(calls - before, before);
  assert.equal((await patient.get('/doctors').expect(200)).body.doctors.length, 37);
});

it('bölüm ucu girişsiz çalışır, yalnızca tekrarsız bölüm adlarını döndürür', async (t) => {
  const { app, login, database } = await setup(t);
  await login('second', 'doctor');
  const { body, headers } = await request(app).get('/api/departments').expect(200);
  assert.deepEqual(body, { departments: ['Göz'] });
  assert.equal(headers['set-cookie'], undefined);
  database.prepare("UPDATE users SET specialty = 'Çocuk Sağlığı' WHERE username = 'second'").run();
  assert.deepEqual((await request(app).get('/api/departments')).body, { departments: ['Çocuk Sağlığı', 'Göz'] });
});
