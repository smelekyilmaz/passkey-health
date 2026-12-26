import assert from 'node:assert/strict';
import { it } from 'node:test';
import request from 'supertest';
import { demoDoctors, seedDemoDoctors } from '../src/database/demoDoctors.js';
import { AppointmentService } from '../src/services/appointment.service.js';
import { setup, startsAt } from './helpers/clinic.js';

const halfHour = 30 * 60 * 1000;
const day = 48 * halfHour;
const base = '/api/patient';
const fullDate = '2030-06-11';
const fullStart = startsAt + day;
const all = (database, table) => database.prepare(`SELECT * FROM ${table}`).all();
const opened = async (user) => (await user.notices()).notifications.filter((entry) => entry.type === 'SLOT_OPENED');

function insertVisit(database, patient, doctor, time, status = 'scheduled') {
  return Number(database.prepare(`
    INSERT INTO appointments (patient_id, doctor_id, starts_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)
  `).run(patient.id, doctor.id, time, status).lastInsertRowid);
}

// 11 Haziran 2030 salı gününün 16 saatini başka bir hastayla doldurur.
async function fullDay(t, approvalMode) {
  const clinic = await setup(t, approvalMode);
  const filler = await clinic.login('filler', 'patient');
  const ids = Array.from({ length: 16 }, (_, index) => (
    insertVisit(clinic.database, filler, clinic.doctor, fullStart + index * halfHour)
  ));
  const join = (user, date = fullDate, doctorId = clinic.doctor.id) => user.choose('post', '/waitlist', { doctorId, date });
  return { ...clinic, filler, ids, join };
}

it('hasta yalnızca kendi favorilerini görür ve değiştirir', async (t) => {
  const { app, patient, doctor, login, database } = await setup(t);
  const other = await login('other', 'patient');
  const isFavorite = async (user) => (await user.get('/doctors').expect(200)).body.doctors[0].favorite;
  const path = '/favorites/' + doctor.id;
  await patient.choose('put', path).expect(204);
  await patient.choose('put', path).expect(204);
  assert.deepEqual([await isFavorite(patient), await isFavorite(other)], [true, false]);
  await other.choose('delete', path).expect(204);
  assert.equal(await isFavorite(patient), true);
  await other.choose('put', path, { patientId: patient.id }).expect(204);
  await patient.choose('delete', path).expect(204);
  assert.deepEqual(all(database, 'favorites'), [{ patient_id: other.id, doctor_id: doctor.id }]);
  for (const id of [other.id, 999]) await patient.choose('put', '/favorites/' + id).expect(404);
  await patient.choose('put', '/favorites/abc').expect(400);
  await doctor.choose('put', path).expect(403);
  await patient.choose('put', path).unset('X-CSRF-Token').expect(403);
  await patient.choose('put', path).set('Origin', 'https://other.test').expect(403);
  await request(app).put(base + path).send({}).expect(401);
  assert.equal(all(database, 'favorites').length, 1);
});

it('bekleme listesine yalnızca dolu, açık ve 60 gün içindeki güne girilir', async (t) => {
  const { patient, doctor, database, join } = await fullDay(t);
  const empty = await join(patient, '2030-06-12').expect(409);
  assert.match(empty.body.message, /boş saat var/);
  for (const [date, pattern] of [['2030-06-15', /hafta sonu/], ['2030-07-15', /Resmî tatil/], ['2030-08-12', /60 gün/],
    ['2030-06-07', /ileri bir tarih/], ['2030-02-30', /tarih/], ['', /tarih/], [null, /tarih/], [5, /tarih/]]) {
    assert.match((await join(patient, date).expect(400)).body.message, pattern);
  }
  for (const doctorId of [patient.id, 999, '1', null]) await join(patient, fullDate, doctorId).expect(400);
  await doctor.close({ date: '2030-06-13' }).expect(204);
  assert.match((await join(patient, '2030-06-13').expect(400)).body.message, /kapattı/);
  assert.equal(all(database, 'waitlist').length, 0);

  const read = async () => (await patient.get(`/availability?doctorId=${doctor.id}&date=${fullDate}`).expect(200)).body;
  assert.deepEqual([(await read()).canWait, (await read()).waitlistId], [true, null]);
  const { body } = await join(patient).expect(201);
  assert.deepEqual([(await read()).canWait, (await read()).waitlistId], [false, body.id]);
  assert.match((await join(patient).expect(409)).body.message, /zaten bekleme/);
  assert.equal(all(database, 'waitlist').length, 1);
});

it('o gün aynı doktorla randevusu olan hasta listeye giremez', async (t) => {
  const { filler, doctor, database, join } = await fullDay(t);
  assert.match((await join(filler).expect(409)).body.message, /zaten bir randevunuz/);
  const { body } = await filler.get(`/availability?doctorId=${doctor.id}&date=${fullDate}`);
  assert.equal(body.canWait, false);
  assert.equal(all(database, 'waitlist').length, 0);
});

it('hasta başkasının bekleme kaydını göremez ve silemez', async (t) => {
  const { app, patient, doctor, login, database, join } = await fullDay(t);
  const other = await login('other', 'patient');
  const { body: { id } } = await join(patient).expect(201);
  const read = async (user) => (await user.raw(base + '/waitlist').expect(200)).body.entries;
  assert.deepEqual(await read(patient), [{ id, doctorId: doctor.id, date: fullDate, doctor: 'doctor' }]);
  assert.deepEqual(await read(other), []);
  const refused = await other.choose('delete', '/waitlist/' + id).expect(404);
  assert.deepEqual(refused.body, (await other.choose('delete', '/waitlist/999').expect(404)).body);
  await doctor.raw(base + '/waitlist').expect(403);
  await doctor.choose('delete', '/waitlist/' + id).expect(403);
  await patient.choose('delete', '/waitlist/' + id).unset('X-CSRF-Token').expect(403);
  await patient.choose('delete', '/waitlist/' + id).set('Origin', 'https://other.test').expect(403);
  await join(patient).unset('X-CSRF-Token').expect(403);
  await request(app).get(base + '/waitlist').expect(401);
  assert.equal(all(database, 'waitlist').length, 1);
  await patient.choose('delete', '/waitlist/' + id).expect(204);
  assert.deepEqual(await read(patient), []);
});

it('iptal, ret, geri çekme, taşıma ve saat açma listedekilere birer bildirim gönderir', async (t) => {
  const { patient, doctor, filler, login, database, ids, join } = await fullDay(t);
  const other = await login('other', 'patient');
  const outsider = await login('outsider', 'patient');
  for (const user of [patient, other]) await join(user).expect(201);
  const refill = (status = 'scheduled') => database.prepare(`
    UPDATE appointments SET status = ?, starts_at = ?, closed_by = NULL, reason = NULL, previous_starts_at = NULL WHERE id = ?
  `).run(status, fullStart, ids[0]);
  const actions = [
    ['scheduled', () => doctor.change(ids[0], 'cancel')],
    ['scheduled', () => filler.change(ids[0], 'cancel')],
    ['pending', () => doctor.change(ids[0], 'reject')],
    ['pending', () => filler.change(ids[0], 'withdraw')],
    ['scheduled', () => doctor.change(ids[0], 'reschedule', { from: fullStart, startsAt: fullStart + day })],
  ];
  let expected = 0;
  for (const [status, run] of actions) {
    refill(status);
    await run().expect(204);
    expected += 1;
    for (const user of [patient, other]) assert.equal((await opened(user)).length, expected);
  }
  database.prepare('UPDATE appointments SET starts_at = ? WHERE id = ?').run(fullStart + day, ids[0]);
  await doctor.close({ startsAt: fullStart }).expect(204);
  await doctor.open({ startsAt: fullStart }).expect(204);
  await doctor.close({ startsAt: fullStart }).expect(204);
  await doctor.open({ date: fullDate }).expect(204);
  const [notice, ...rest] = await opened(patient);
  assert.equal(rest.length, expected + 1);
  assert.deepEqual([notice.name, notice.date, notice.doctorId, notice.appointmentId, notice.startsAt, notice.read],
    ['doctor', fullDate, doctor.id, null, null, false]);
  assert.equal((await opened(outsider)).length + (await opened(filler)).length + (await opened(doctor)).length, 0);
  assert.equal(all(database, 'waitlist').length, 2);
});

it('zaten yeri olan günde ikinci iptal yeniden bildirim üretmez, gün dolup açılınca üretir', async (t) => {
  const { patient, doctor, database, login, ids, join } = await fullDay(t);
  await join(patient).expect(201);
  await doctor.change(ids[0], 'cancel').expect(204);
  await doctor.change(ids[1], 'cancel').expect(204);
  assert.equal((await opened(patient)).length, 1);
  // Aynı gün içinde taşıma ve boş günde başka saat açma da bildirim üretmez.
  await doctor.change(ids[2], 'reschedule', { from: fullStart + 2 * halfHour, startsAt: fullStart }).expect(204);
  await doctor.close({ startsAt: fullStart + halfHour }).expect(204);
  await doctor.open({ date: fullDate }).expect(204);
  assert.equal((await opened(patient)).length, 1);
  const other = await login('other', 'patient');
  const booked = [];
  for (const index of [1, 2]) booked.push((await other.book({ startsAt: fullStart + index * halfHour }).expect(201)).body.id);
  await other.change(booked[0], 'cancel').expect(204);
  assert.equal((await opened(patient)).length, 2);
  assert.equal((await opened(other)).length, 0);
  // Saat kimseye ayrılmaz, listede olmayan hasta da alabilir.
  const outsider = await login('outsider', 'patient');
  const results = await Promise.all([outsider, patient].map((user) => user.book({ startsAt: fullStart + halfHour })));
  assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
  assert.equal(all(database, 'waitlist').length, results[1].status === 201 ? 0 : 1);
});

it('randevu alan veya o güne taşınan hasta listeden çıkar, diğer kayıtlar kalır', async (t) => {
  const { patient, doctor, login, database, ids, join } = await fullDay(t);
  const other = await login('other', 'patient');
  for (const user of [patient, other]) await join(user).expect(201);
  await doctor.change(ids[0], 'cancel').expect(204);
  await patient.book({ startsAt: fullStart }).expect(201);
  assert.deepEqual(all(database, 'waitlist').map((row) => row.patient_id), [other.id]);
  const { body } = await other.book({ startsAt: fullStart + day }).expect(201);
  assert.equal(all(database, 'waitlist').length, 1);
  await doctor.change(ids[1], 'cancel').expect(204);
  await doctor.change(body.id, 'reschedule', { from: fullStart + day, startsAt: fullStart + halfHour }).expect(204);
  assert.equal(all(database, 'waitlist').length, 0);
});

it('geçmiş bekleme kayıtları görünmez ve sonraki işlemde temizlenir', async (t) => {
  const { patient, doctor, database, ids } = await fullDay(t);
  const insert = database.prepare('INSERT INTO waitlist (patient_id, doctor_id, date, created_at) VALUES (?, ?, ?, 1)');
  const service = new AppointmentService(database);
  const operations = [
    () => service.joinWaitlist(patient.id, doctor.id, fullDate),
    () => service.book(patient.id, { doctorId: doctor.id, startsAt: fullStart + day, visitType: 'first', expectedFee: null }),
    () => service.transition(doctor.id, 'doctor', ids[0], 'cancel'),
  ];
  for (const run of operations) {
    insert.run(patient.id, doctor.id, '2030-06-07');
    assert.ok(service.waitlistEntries(patient.id).every((entry) => entry.date >= '2030-06-10'));
    run();
    assert.deepEqual(all(database, 'waitlist').map((row) => row.date), [fullDate]);
  }
  t.mock.timers.setTime(Date.parse('2030-06-12T00:00:00+03:00'));
  assert.deepEqual(service.waitlistEntries(patient.id), []);
});

it('işlem veya bildirim başarısızsa randevu, kapalı saat, liste ve bildirim değişmez', async (t) => {
  const { patient, doctor, filler, database, ids, join } = await fullDay(t);
  t.mock.method(console, 'error', () => {});
  await join(patient).expect(201);
  await doctor.change(ids[1], 'cancel').expect(204);
  await doctor.close({ startsAt: fullStart + halfHour }).expect(204);
  const read = () => ['appointments', 'appointment_events', 'doctor_blocks', 'waitlist', 'notifications'].map((table) => all(database, table));
  const before = read();
  database.exec(`CREATE TRIGGER fail_opened BEFORE INSERT ON notifications WHEN NEW.event_id IS NULL
    BEGIN SELECT RAISE(ABORT, 'test'); END`);
  await doctor.change(ids[0], 'cancel').expect(500);
  await filler.change(ids[0], 'cancel').expect(500);
  await doctor.change(ids[0], 'reschedule', { from: fullStart, startsAt: fullStart + day }).expect(500);
  await doctor.open({ startsAt: fullStart + halfHour }).expect(500);
  assert.deepEqual(read(), before);
  database.exec('DROP TRIGGER fail_opened');
  await doctor.open({ startsAt: fullStart + halfHour }).expect(204);
  assert.equal((await opened(patient)).length, 2);
});

it('eş zamanlı iki iptalde listedeki hasta tek bildirim alır', async (t) => {
  const { patient, doctor, filler, ids, join } = await fullDay(t);
  await join(patient).expect(201);
  const results = await Promise.all([doctor.change(ids[0], 'cancel'), filler.change(ids[0], 'cancel'), filler.change(ids[1], 'cancel')]);
  assert.deepEqual(results.map((result) => result.status).sort(), [204, 204, 409]);
  assert.equal((await opened(patient)).length, 1);
});

it('hasta yalnızca kendi tamamlanmış randevusunu 1 ile 5 arasında puanlar', async (t) => {
  const { app, patient, doctor, login, database } = await setup(t);
  const other = await login('other', 'patient');
  const id = insertVisit(database, patient, doctor, startsAt - day, 'completed');
  const rate = (user, visit, score) => user.choose('put', `/visits/${visit}/rating`, { score });
  for (const score of [0, 6, -1, 2.5, '5', null, undefined, true, [5], {}]) await rate(patient, id, score).expect(400);
  assert.equal(all(database, 'ratings').length, 0);
  await rate(patient, id, 1).expect(204);
  await rate(patient, id, 5).expect(204);
  assert.deepEqual((await patient.raw(`${base}/visits/${id}`).expect(200)).body, { doctorId: doctor.id, score: 5 });
  await rate(other, id, 1).expect(404);
  await other.raw(`${base}/visits/${id}`).expect(404);
  await rate(doctor, id, 1).expect(403);
  await doctor.raw(`${base}/visits/${id}`).expect(403);
  await rate(patient, id, 1).unset('X-CSRF-Token').expect(403);
  await rate(patient, id, 1).set('Origin', 'https://other.test').expect(403);
  await request(app).put(`${base}/visits/${id}/rating`).send({ score: 1 }).expect(401);
  for (const [index, status] of ['pending', 'scheduled', 'cancelled', 'rejected'].entries()) {
    await rate(patient, insertVisit(database, patient, doctor, startsAt + index * halfHour, status), 5).expect(409);
  }
  await rate(patient, 999, 5).expect(404);
  assert.deepEqual(all(database, 'ratings').map((row) => [row.appointment_id, row.score]), [[id, 5]]);
});

it('ortalama en az üç puanla görünür, doktorlar birbirine karışmaz', async (t) => {
  const { patient, doctor, login, database } = await setup(t);
  const other = await login('second', 'doctor');
  const card = async (id) => {
    const { ratingCount, ratingAverage } = (await patient.get('/doctors')).body.doctors.find((entry) => entry.id === id);
    return [ratingCount, ratingAverage];
  };
  assert.deepEqual(await card(doctor.id), [0, null]);
  const expected = [[1, null], [2, null], [3, 4.3], [4, 3.5]];
  for (const [index, score] of [5, 4, 4, 1].entries()) {
    const id = insertVisit(database, patient, doctor, startsAt - (index + 1) * day, 'completed');
    await patient.choose('put', `/visits/${id}/rating`, { score }).expect(204);
    assert.deepEqual(await card(doctor.id), expected[index]);
  }
  assert.deepEqual(await card(other.id), [0, null]);
});

it('puan ve veren hasta doktora dönen hiçbir yanıtta bulunmaz', async (t) => {
  const { patient, doctor, database } = await setup(t);
  const ids = [1, 2, 3].map((index) => insertVisit(database, patient, doctor, startsAt - index * day, 'completed'));
  const paths = ['/api/appointments', ...ids.map((id) => '/api/appointments/' + id), '/api/appointments/calendar?from=2030-06-03&days=7',
    '/api/doctor/summary', ...ids.map((id) => '/api/doctor/visits/' + id), '/api/notifications', '/api/auth/profile',
    '/api/auth/security-events'];
  const read = async () => {
    const bodies = [];
    for (const path of paths) bodies.push((await doctor.raw(path).expect(200)).text);
    return bodies;
  };
  const before = await read();
  for (const [index, id] of ids.entries()) await patient.choose('put', `/visits/${id}/rating`, { score: index + 2 }).expect(204);
  // Puanlamadan önceki ve sonraki yanıtlar birebir aynıdır.
  assert.deepEqual(await read(), before);
  assert.equal(/rating|score|puan/i.test(before.join()), false);
  for (const path of ['/api/appointments/doctors', `${base}/visits/${ids[0]}`]) await doctor.raw(path).expect(403);
});

it('doktor tanıtımını kendisi düzenler, sınırlar sunucuda uygulanır', async (t) => {
  const { app, patient, doctor, login, database } = await setup(t);
  const other = await login('second', 'doctor');
  const card = async () => {
    const { experienceYears, bio } = (await patient.get('/doctors')).body.doctors.find((entry) => entry.id === doctor.id);
    return { experienceYears, bio };
  };
  const text = '<b>Göz</b> muayenesi';
  assert.deepEqual((await doctor.introduce({ experienceYears: 60, bio: ` <b>Göz</b> \r\n muayenesi ` }).expect(200)).body,
    { experienceYears: 60, bio: text });
  assert.deepEqual(await card(), { experienceYears: 60, bio: text });
  for (const experienceYears of [-1, 61, 1.5, '5', undefined, true]) await doctor.introduce({ experienceYears, bio: null }).expect(400);
  for (const bio of ['a'.repeat(301), 5, undefined, {}, 'a\u0000b']) await doctor.introduce({ experienceYears: 1, bio }).expect(400);
  await patient.introduce({ experienceYears: 1, bio: 'x' }).expect(403);
  await doctor.introduce({ experienceYears: 1, bio: 'x' }).unset('X-CSRF-Token').expect(403);
  await doctor.introduce({ experienceYears: 1, bio: 'x' }).set('Origin', 'https://other.test').expect(403);
  await request(app).patch('/api/doctor/profile').send({ experienceYears: 1, bio: 'x' }).expect(401);
  await other.introduce({ experienceYears: 2, bio: 'Diğer', doctorId: doctor.id }).expect(200);
  assert.deepEqual(await card(), { experienceYears: 60, bio: text });
  await doctor.introduce({ experienceYears: 0, bio: 'ş'.repeat(300) }).expect(200);
  assert.deepEqual(await card(), { experienceYears: 0, bio: 'ş'.repeat(300) });
  await doctor.introduce({ experienceYears: null, bio: '  ' }).expect(200);
  assert.deepEqual(await card(), { experienceYears: null, bio: null });
  assert.equal(database.prepare('SELECT bio FROM users WHERE id = ?').pluck().get(patient.id), null);
});

it('seed tanıtımı yalnızca kurgusal doktorlara yazar, yazılmış tanıtımı korur ve puan eklemez', async (t) => {
  const { doctor, patient, database } = await setup(t);
  assert.ok(demoDoctors.every(({ experienceYears, bio }) => Number.isInteger(experienceYears) && experienceYears >= 0
    && experienceYears <= 60 && bio.length <= 300 && /demo için kurgulanmıştır/.test(bio)
    && !/ödül|başarı|puan|en iyi|uzman/i.test(bio)));
  seedDemoDoctors(database);
  database.prepare("UPDATE users SET experience_years = NULL, bio = NULL WHERE username LIKE 'demo.%'").run();
  const [first] = demoDoctors;
  database.prepare("UPDATE users SET bio = 'Önceden yazılmış' WHERE username = ?").run(first.username);
  const others = () => database.prepare("SELECT * FROM users WHERE username NOT LIKE 'demo.%' ORDER BY id").all();
  const before = others();
  assert.deepEqual(seedDemoDoctors(database), { added: 0, updated: 36, skipped: 0 });
  assert.deepEqual(others(), before);
  assert.deepEqual(before.map((row) => [row.id, row.experience_years, row.bio]), [[doctor.id, null, null], [patient.id, null, null]]);
  const rows = database.prepare("SELECT experience_years AS experienceYears, bio FROM users WHERE username LIKE 'demo.%' ORDER BY id").all();
  assert.deepEqual(rows, demoDoctors.map(({ experienceYears, bio }, index) => ({ experienceYears, bio: index ? bio : 'Önceden yazılmış' })));
  for (const table of ['ratings', 'favorites', 'waitlist', 'notifications', 'appointments']) assert.equal(all(database, table).length, 0);
  assert.deepEqual(seedDemoDoctors(database), { added: 0, updated: 0, skipped: 36 });
});
