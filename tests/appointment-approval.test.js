import assert from 'node:assert/strict';
import { it } from 'node:test';
import request from 'supertest';
import { seedDemoDoctors } from '../src/database/demoDoctors.js';
import { base, date, setup, startsAt } from './helpers/clinic.js';

const halfHour = 30 * 60 * 1000;
const later = startsAt + 4 * halfHour;
const nextDay = startsAt + 24 * 60 * 60 * 1000;

const manual = (t) => setup(t, 'manual');
const rows = (database) => database.prepare('SELECT * FROM appointments ORDER BY id').all();
const row = (database, id = 1) => database.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
const move = (actor, id, to, from = startsAt) => actor.change(id, 'reschedule', { from, startsAt: to });
const statuses = (results) => results.map((result) => result.status).sort();

async function freeSlots(patient, doctor) {
  const { body } = await patient.get('/availability?doctorId=' + doctor.id + '&date=' + date).expect(200);
  return body.slots;
}

async function planned(t) {
  const context = await manual(t);
  await context.patient.book().expect(201);
  await context.doctor.change(1, 'approve').expect(204);
  return context;
}

it('elle onaylayan doktora talep bekler, onaydan sonra planlanır', async (t) => {
  const { patient, doctor, database } = await manual(t);
  const { body } = await patient.book({ status: 'scheduled' }).expect(201);
  assert.equal(body.status, 'pending');
  assert.equal(row(database).status, 'pending');
  await doctor.change(1, 'approve').expect(204);
  assert.equal(row(database).status, 'scheduled');
  assert.equal((await patient.get()).body.appointments[0].status, 'scheduled');
});

it('kurgusal doktor otomatik onaylar, Dr. Ece Demo gibi normal doktor onaylamaz', async (t) => {
  const { patient, doctor, database } = await manual(t);
  seedDemoDoctors(database);
  const demo = database.prepare("SELECT id, consultation_fee AS fee FROM users WHERE username = 'demo.defne.karacay'").get();
  assert.equal((await patient.book({ doctorId: demo.id, expectedFee: demo.fee }).expect(201)).body.status, 'scheduled');
  assert.equal((await patient.book({ startsAt: later }).expect(201)).body.status, 'pending');
  assert.deepEqual(rows(database).map((item) => [item.doctor_id, item.status]),
    [[demo.id, 'scheduled'], [doctor.id, 'pending']]);
});

it('durum geçiş tablosunun dışındaki her işlem reddedilir ve kaydı değiştirmez', async (t) => {
  const { patient, doctor, database } = await manual(t);
  const allowed = {
    before: {
      pending: { 'doctor approve': 'scheduled', 'doctor reject': 'rejected', 'patient withdraw': 'cancelled' },
      scheduled: { 'doctor cancel': 'cancelled', 'doctor reschedule': 'scheduled', 'patient cancel': 'cancelled' },
    },
    after: { pending: {}, scheduled: { 'doctor complete': 'completed' } },
  };
  const actions = ['doctor approve', 'doctor reject', 'doctor cancel', 'doctor complete', 'doctor reschedule',
    'patient cancel', 'patient withdraw'];
  const actors = { doctor, patient };
  let checked = 0;
  for (const time of ['before', 'after']) {
    if (time === 'after') t.mock.timers.setTime(startsAt);
    for (const status of ['pending', 'scheduled', 'completed', 'cancelled', 'rejected']) {
      for (const action of actions) {
        database.exec('DELETE FROM notifications; DELETE FROM appointment_events; DELETE FROM appointments');
        database.prepare(`
          INSERT INTO appointments (id, patient_id, doctor_id, starts_at, status, created_at, updated_at)
          VALUES (1, ?, ?, ?, ?, 1, 1)
        `).run(patient.id, doctor.id, startsAt, status);
        const before = row(database);
        const [actor, name] = action.split(' ');
        const expected = allowed[time][status]?.[action];
        const data = name === 'reschedule' ? { from: startsAt, startsAt: later } : {};
        const response = await actors[actor].change(1, name, data);
        assert.equal(response.status, expected ? 204 : 409, [time, status, action].join(' '));
        if (expected) assert.equal(row(database).status, expected);
        else assert.deepEqual(row(database), before);
        assert.equal(database.prepare('SELECT count(*) FROM appointment_events').pluck().get(), expected ? 1 : 0);
        checked += 1;
      }
    }
  }
  assert.equal(checked, 70);
});

it('hasta doktor işlemlerini, doktor hasta işlemini yapamaz', async (t) => {
  const { patient, doctor, database } = await manual(t);
  await patient.book().expect(201);
  const before = row(database);
  for (const action of ['approve', 'reject', 'complete', 'reschedule']) {
    await patient.change(1, action, { from: startsAt, startsAt: later, role: 'doctor' }).expect(403);
  }
  await patient.get('/1/availability?date=' + date).expect(403);
  await doctor.change(1, 'withdraw').expect(403);
  assert.deepEqual(row(database), before);
});

it('başka doktorun ve başka hastanın randevusunda işlem yapılamaz', async (t) => {
  const { patient, doctor, login, database } = await manual(t);
  const otherDoctor = await login('second', 'doctor');
  const otherPatient = await login('other', 'patient');
  await patient.book().expect(201);
  for (const approve of [false, true]) {
    if (approve) await doctor.change(1, 'approve').expect(204);
    const before = row(database);
    for (const action of ['approve', 'reject', 'cancel', 'complete']) await otherDoctor.change(1, action).expect(404);
    await move(otherDoctor, 1, later).expect(404);
    await otherDoctor.get('/1/availability?date=' + date).expect(404);
    for (const action of ['cancel', 'withdraw']) await otherPatient.change(1, action).expect(404);
    await doctor.change(99, 'approve').expect(404);
    assert.deepEqual(row(database), before);
  }
});

it('oturum, origin ve CSRF kontrolü yeni işlemleri de korur', async (t) => {
  const { app, patient, doctor, database } = await manual(t);
  await patient.book().expect(201);
  for (const action of ['approve', 'reject', 'cancel', 'reschedule']) {
    await request(app).patch(base + '/1/' + action).send({}).expect(401);
    await doctor.change(1, action).unset('X-CSRF-Token').expect(403);
    await doctor.change(1, action).set('Origin', 'https://other.test').expect(403);
  }
  await request(app).get(base + '/1/availability').expect(401);
  assert.equal(row(database).status, 'pending');
});

it('bekleyen talep saati iki taraf için de dolu tutar', async (t) => {
  const { patient, doctor, login, database } = await manual(t);
  const otherDoctor = await login('second', 'doctor');
  const otherPatient = await login('other', 'patient');
  await patient.book().expect(201);
  assert.equal((await freeSlots(otherPatient, doctor)).includes(startsAt), false);
  await otherPatient.book().expect(409);
  await patient.book({ doctorId: otherDoctor.id }).expect(409);
  const { doctors } = (await patient.get('/doctors')).body;
  assert.equal(doctors.find((entry) => entry.id === doctor.id).nextSlot, startsAt + halfHour);
  assert.equal(rows(database).length, 1);
});

it('ret, doktor iptali ve geri çekme saati açar, kayıt ve neden geçmişte kalır', async (t) => {
  const { patient, doctor, database } = await manual(t);
  const close = [
    async () => doctor.change(1, 'reject', { reason: '  <b>İzinliyim</b>  ' }).expect(204),
    async () => {
      await doctor.change(2, 'approve').expect(204);
      await doctor.change(2, 'cancel', { reason: 'Acil ameliyat' }).expect(204);
    },
    async () => patient.change(3, 'withdraw', { reason: 'hasta nedeni' }).expect(204),
  ];
  for (const action of close) {
    await patient.book().expect(201);
    assert.equal((await freeSlots(patient, doctor)).includes(startsAt), false);
    await action();
    assert.equal((await freeSlots(patient, doctor)).includes(startsAt), true);
  }
  assert.deepEqual(rows(database).map((item) => [item.status, item.closed_by, item.reason]), [
    ['rejected', 'doctor', '<b>İzinliyim</b>'],
    ['cancelled', 'doctor', 'Acil ameliyat'],
    ['cancelled', 'patient', null],
  ]);
  const { appointments } = (await patient.get()).body;
  assert.deepEqual(appointments.map((item) => [item.status, item.closedBy, item.reason]),
    rows(database).map((item) => [item.status, item.closed_by, item.reason]));
});

it('neden isteğe bağlıdır, uzun, çok satırlı veya metin olmayan neden reddedilir', async (t) => {
  const { patient, doctor, database } = await manual(t);
  await patient.book().expect(201);
  for (const reason of ['x'.repeat(201), 'bir\niki', 5, {}, ['x']]) {
    await doctor.change(1, 'reject', { reason }).expect(400);
  }
  assert.equal(row(database).status, 'pending');
  await doctor.change(1, 'reject', { reason: '   ' }).expect(204);
  assert.equal(row(database).reason, null);
  await patient.book().expect(201);
  await doctor.change(2, 'reject', { reason: 'ş'.repeat(200) }).expect(204);
  assert.equal(row(database, 2).reason.length, 200);
});

it('taşınan randevu eski saati açar, yenisini doldurur ve hasta iki saati de görür', async (t) => {
  const { patient, doctor, database } = await planned(t);
  await move(doctor, 1, nextDay).expect(204);
  assert.equal((await freeSlots(patient, doctor)).includes(startsAt), true);
  const saved = row(database);
  assert.deepEqual([saved.status, saved.starts_at, saved.previous_starts_at], ['scheduled', nextDay, startsAt]);
  const [seen] = (await patient.get()).body.appointments;
  assert.deepEqual([seen.startsAt, seen.previousStartsAt], [nextDay, startsAt]);
  await patient.book({ startsAt: nextDay }).expect(409);
  await patient.book().expect(201);
});

it('dolu, geçmiş, mesai dışı, aynı ve geçersiz saate taşınamaz', async (t) => {
  const { patient, doctor, login, database } = await planned(t);
  const otherDoctor = await login('second', 'doctor');
  const otherPatient = await login('other', 'patient');
  await otherPatient.book({ startsAt: later }).expect(201);
  await patient.book({ doctorId: otherDoctor.id, startsAt: later + halfHour }).expect(201);
  const before = rows(database);

  await move(doctor, 1, later).expect(409);
  await move(doctor, 1, later + halfHour).expect(409);
  const invalid = [startsAt, startsAt - 24 * 60 * 60 * 1000, startsAt - halfHour, startsAt + 16 * halfHour,
    startsAt + 1, null, '2030-06-10', 1e16];
  for (const time of invalid) await move(doctor, 1, time).expect(400);
  await doctor.change(1, 'reschedule', { startsAt: nextDay }).expect(400);
  assert.deepEqual(rows(database).map((item) => [item.starts_at, item.status]),
    before.map((item) => [item.starts_at, item.status]));

  const { slots, allSlots } = (await doctor.get('/1/availability?date=' + date).expect(200)).body;
  assert.equal(allSlots.length, 16);
  assert.deepEqual(allSlots.filter((time) => !slots.includes(time)), [startsAt, later, later + halfHour]);
  await doctor.get('/1/availability?date=2030-06-09').expect(400);
});

it('süresi geçen talep onaylanamaz ve hiçbir işlemle değişmez', async (t) => {
  const { patient, doctor, database } = await manual(t);
  await patient.book().expect(201);
  const before = row(database);
  t.mock.timers.setTime(startsAt);
  await doctor.change(1, 'approve').expect(409);
  await doctor.change(1, 'reject').expect(409);
  await patient.change(1, 'withdraw').expect(409);
  assert.deepEqual(row(database), before);
});

it('eş zamanlı onaylama, ret ve geri çekmeden yalnızca biri kazanır', async (t) => {
  const { patient, doctor, database } = await manual(t);
  const pairs = [
    [() => doctor.change(1, 'reject'), () => patient.change(1, 'withdraw'), ['rejected', 'cancelled']],
    [() => doctor.change(2, 'approve'), () => patient.change(2, 'withdraw'), ['scheduled', 'cancelled']],
    [() => patient.change(3, 'withdraw'), () => doctor.change(3, 'approve'), ['cancelled', 'scheduled']],
    [() => doctor.change(4, 'approve'), () => doctor.change(4, 'approve'), ['scheduled', 'scheduled']],
  ];
  for (const [index, [first, second, results]] of pairs.entries()) {
    await patient.book({ startsAt: startsAt + index * halfHour }).expect(201);
    const responses = await Promise.all([first(), second()]);
    assert.deepEqual(statuses(responses), [204, 409]);
    assert.equal(row(database, index + 1).status, results[responses.findIndex((item) => item.status === 204)]);
  }
});

it('eş zamanlı aynı saate taşımadan yalnızca biri kazanır', async (t) => {
  const { patient, doctor, login, database } = await planned(t);
  const other = await login('other', 'patient');
  await other.book({ startsAt: startsAt + halfHour }).expect(201);
  await doctor.change(2, 'approve').expect(204);
  const results = await Promise.all([move(doctor, 1, later), move(doctor, 2, later, startsAt + halfHour)]);
  assert.deepEqual(statuses(results), [204, 409]);
  assert.equal(rows(database).filter((item) => item.starts_at === later).length, 1);
  assert.equal(rows(database).filter((item) => item.previous_starts_at !== null).length, 1);
});

it('aynı randevunun iki eş zamanlı taşınmasından yalnızca biri kazanır', async (t) => {
  const { doctor, database } = await planned(t);
  const results = await Promise.all([move(doctor, 1, later), move(doctor, 1, nextDay)]);
  assert.deepEqual(statuses(results), [204, 409]);
  assert.equal(row(database).starts_at, results[0].status === 204 ? later : nextDay);
  assert.equal(row(database).previous_starts_at, startsAt);
  assert.equal(database.pragma('integrity_check', { simple: true }), 'ok');
  assert.deepEqual(database.pragma('foreign_key_check'), []);
});
