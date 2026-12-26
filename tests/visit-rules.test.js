import assert from 'node:assert/strict';
import { it } from 'node:test';
import { AppointmentService } from '../src/services/appointment.service.js';
import { DoctorPanelService } from '../src/services/doctorPanel.service.js';
import { bookableSlots, isLunchBreak } from '../src/services/clinicCalendar.js';
import { date, setup, startsAt } from './helpers/clinic.js';

const halfHour = 30 * 60 * 1000;
const day = 24 * 60 * 60 * 1000;
const later = startsAt + 4 * halfHour;
const at = (clinicDay, time) => Date.parse(`${clinicDay}T${time}:00+03:00`);
const all = (database, table) => database.prepare(`SELECT * FROM ${table} ORDER BY 1`).all();
const row = (database, id = 1) => database.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
const move = (actor, id, to, from = startsAt) => actor.change(id, 'reschedule', { from, startsAt: to });
const statuses = (results) => results.map((result) => result.status).sort();
const changed = ['appointments', 'appointment_events', 'notifications', 'waitlist'];
const snapshot = (database) => changed.map((table) => all(database, table));
const insertVisit = (database, patient, doctor, time, status = 'scheduled') => Number(database.prepare(`
  INSERT INTO appointments (patient_id, doctor_id, starts_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)
`).run(patient.id, doctor.id, time, status).lastInsertRowid);

it('elle onaylayan doktorda hastanın taşıdığı randevu yeniden onay bekler', async (t) => {
  const { patient, doctor, database } = await setup(t, 'manual');
  await doctor.setFee(500).expect(204);
  await patient.book({ expectedFee: 500, visitType: 'first' }).expect(201);
  await move(patient, 1, later).expect(204);
  assert.deepEqual([row(database).status, row(database).starts_at], ['pending', later]);
  await doctor.change(1, 'approve').expect(204);
  await doctor.setFee(900).expect(204);
  assert.equal((await patient.get()).body.appointments[0].needsApproval, 1);

  const target = startsAt + day;
  const { slots } = (await patient.get('/1/availability?date=2030-06-11').expect(200)).body;
  assert.ok(slots.includes(target));
  await move(patient, 1, target, later).expect(204);
  const moved = row(database);
  assert.deepEqual([moved.status, moved.starts_at, moved.previous_starts_at, moved.fee, moved.visit_type],
    ['pending', target, later, 500, 'first']);
  assert.deepEqual(all(database, 'appointment_events').map((event) => [event.event_type, event.actor]),
    [['REQUESTED', 'patient'], ['RESCHEDULED', 'patient'], ['APPROVED', 'doctor'], ['RESCHEDULED', 'patient']]);
  const { notifications: [notice] } = await doctor.notices();
  assert.deepEqual([notice.type, notice.startsAt, notice.previousStartsAt], ['RESCHEDULE_REQUESTED', target, later]);
  assert.equal((await patient.notices()).notifications.filter((item) => item.type.startsWith('RESCHEDULE')).length, 0);
});

it('otomatik onaylayan doktorda hastanın taşıdığı randevu planlanmış kalır', async (t) => {
  const { patient, doctor, database } = await setup(t);
  await patient.book().expect(201);
  await move(patient, 1, later).expect(204);
  assert.deepEqual([row(database).status, row(database).starts_at], ['scheduled', later]);
  assert.equal((await doctor.notices()).notifications[0].type, 'RESCHEDULED');
  assert.deepEqual(all(database, 'appointment_events').slice(-2).map((event) => [event.event_type, event.actor]),
    [['RESCHEDULED', 'patient'], ['APPROVED', 'system']]);
});

it('hasta başkasının randevusunu taşıyamaz ve saatlerini göremez', async (t) => {
  const { patient, database, login } = await setup(t);
  const other = await login('other', 'patient');
  const stranger = await login('second', 'doctor');
  await patient.book().expect(201);
  const before = snapshot(database);
  for (const actor of [other, stranger]) {
    await move(actor, 1, later).expect(404);
    await actor.get('/1/availability?date=' + date).expect(404);
  }
  await move(other, 99, later).expect(404);
  assert.deepEqual(snapshot(database), before);
});

it('başlamış veya kapanmış randevu hastaca taşınamaz', async (t) => {
  const { patient, doctor, database } = await setup(t);
  const service = new AppointmentService(database);
  const ids = ['cancelled', 'rejected', 'completed', 'no_show']
    .map((status, index) => insertVisit(database, patient, doctor, startsAt + index * halfHour, status));
  ids.push(insertVisit(database, patient, doctor, startsAt), insertVisit(database, patient, doctor, startsAt + halfHour, 'pending'));
  const before = snapshot(database);
  for (const id of ids.slice(0, 4)) await move(patient, id, later, row(database, id).starts_at).expect(409);
  t.mock.timers.setTime(startsAt + halfHour);
  for (const id of ids) {
    assert.throws(() => service.reschedule(patient.id, 'patient', id, row(database, id).starts_at, later), { status: 409 });
  }
  assert.deepEqual(snapshot(database), before);
});

it('taşıma başarısız olunca eski randevu, hareket ve bildirimler aynen kalır', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { patient, doctor, login, database } = await setup(t, 'manual');
  const other = await login('other', 'patient');
  const second = await login('second', 'doctor');
  await patient.book().expect(201);
  await doctor.change(1, 'approve').expect(204);
  await other.book({ startsAt: later }).expect(201);
  await patient.book({ doctorId: second.id, startsAt: later + halfHour }).expect(201);
  await doctor.close({ startsAt: later + 6 * halfHour }).expect(204);
  const before = snapshot(database);

  for (const [to, status] of [[later, 409], [later + halfHour, 409], [later + 6 * halfHour, 409], [startsAt, 400],
    [at(date, '12:00'), 400], [at('2030-06-15', '10:00'), 400], [startsAt + 90 * day, 400], [startsAt - day, 400], [null, 400]]) {
    await move(patient, 1, to).expect(status);
  }
  await move(patient, 1, startsAt + halfHour, later).expect(409);
  await patient.change(1, 'reschedule', { startsAt: startsAt + halfHour }).expect(400);
  database.exec("CREATE TRIGGER stop_notice BEFORE INSERT ON notifications BEGIN SELECT RAISE(ABORT, 'durduruldu'); END");
  await move(patient, 1, startsAt + halfHour).expect(500);
  assert.deepEqual(snapshot(database), before);
});

it('eş zamanlı taşımalarda yalnızca biri kazanır, kaybedenin randevusu kalır', async (t) => {
  const { patient, database, login } = await setup(t);
  const other = await login('other', 'patient');
  await patient.book().expect(201);
  await other.book({ startsAt: startsAt + halfHour }).expect(201);
  assert.deepEqual(statuses(await Promise.all([move(patient, 1, later), move(other, 2, later, startsAt + halfHour)])), [204, 409]);
  assert.deepEqual(all(database, 'appointments').filter((visit) => visit.starts_at === later).length, 1);
  const loser = all(database, 'appointments').find((visit) => visit.starts_at !== later);
  assert.deepEqual([loser.status, loser.starts_at], ['scheduled', startsAt + (loser.id - 1) * halfHour]);

  const winner = loser.id === 1 ? [other, 2] : [patient, 1];
  const targets = [later + halfHour, later + 5 * halfHour];
  assert.deepEqual(statuses(await Promise.all(targets.map((to) => move(...winner, to, later)))), [204, 409]);
});

it('doktor, bu sırada başka saate taşınan randevuyu ekrandaki eski saatle işleyemez', async (t) => {
  const { patient, doctor, database } = await setup(t, 'manual');
  await patient.book().expect(201);
  await move(patient, 1, later).expect(204);
  const before = snapshot(database);
  for (const action of ['approve', 'reject']) {
    const { body } = await doctor.change(1, action, { from: startsAt }).expect(409);
    assert.match(body.message, /bu sırada değişti/);
  }
  await patient.change(1, 'withdraw', { from: startsAt }).expect(409);
  await doctor.change(1, 'approve', { from: 'x' }).expect(400);
  assert.deepEqual(snapshot(database), before);
  await doctor.change(1, 'approve', { from: later }).expect(204);
});

it('hastanın başka güne taşıması dolu günü açar ve bekleyene bildirilir', async (t) => {
  const { patient, doctor, login, database } = await setup(t);
  const waiting = await login('waiting', 'patient');
  const filler = await login('filler', 'patient');
  const [first, ...rest] = bookableSlots('2030-06-11');
  await patient.book({ startsAt: first }).expect(201);
  for (const time of rest) await filler.book({ startsAt: time }).expect(201);
  await waiting.choose('post', '/waitlist', { doctorId: doctor.id, date: '2030-06-11' }).expect(201);
  await move(patient, 1, startsAt, first).expect(204);
  assert.equal((await waiting.notices()).notifications.filter((item) => item.type === 'SLOT_OPENED').length, 1);
  assert.equal(all(database, 'waitlist').length, 1);
});

it('muayene türü zorunludur, iki taraf görür, eski randevuda boş kalır', async (t) => {
  const { patient, doctor, database } = await setup(t);
  for (const visitType of [undefined, null, '', 'other', 1]) await patient.book({ visitType }).expect(400);
  assert.equal(all(database, 'appointments').length, 0);
  await patient.book({ visitType: 'first' }).expect(201);
  insertVisit(database, patient, doctor, later);
  for (const actor of [patient, doctor]) {
    assert.deepEqual((await actor.get()).body.appointments.map((visit) => visit.visitType), ['first', null]);
    assert.equal((await actor.get('/1')).body.visitType, 'first');
  }
  assert.ok(!JSON.stringify((await doctor.notices()).notifications).includes('first'));
});

it('öğle arasının sınırları: 11.30 ve 13.00 açık, 12.00 ve 12.30 kapalıdır', async (t) => {
  const { patient, doctor } = await setup(t);
  assert.deepEqual(['11:30', '12:00', '12:30', '13:00'].map((time) => isLunchBreak(at(date, time))), [false, true, true, false]);
  const { slots, allSlots } = (await patient.get(`/availability?doctorId=${doctor.id}&date=${date}`)).body;
  assert.equal(allSlots.length, 14);
  for (const time of ['12:00', '12:30']) {
    assert.ok(!slots.includes(at(date, time)));
    assert.match((await patient.book({ startsAt: at(date, time) }).expect(400)).body.message, /öğle arası/);
  }
  await patient.book({ startsAt: at(date, '11:30') }).expect(201);
  await patient.book({ startsAt: at(date, '13:00') }).expect(201);
  for (const actor of [doctor, patient]) {
    for (const time of ['12:00', '12:30']) await move(actor, 1, at(date, time), at(date, '11:30')).expect(400);
  }
  const { days: [today] } = (await doctor.get(`/calendar?from=${date}&days=1`)).body;
  assert.deepEqual([today.allSlots.length, today.lunchSlots], [16, [at(date, '12:00'), at(date, '12:30')]]);
  await doctor.close({ startsAt: at(date, '12:00') }).expect(400);
});

it('en yakın saat öğle arasını atlar, kalan saatler kapalıysa gün kapalı görünür', async (t) => {
  const { patient, doctor, database } = await setup(t);
  const service = new AppointmentService(database);
  t.mock.timers.setTime(at(date, '11:40'));
  assert.equal(service.doctors().doctors[0].nextSlot, at(date, '13:00'));
  service.closeTimes(doctor.id, { date });
  assert.equal(service.availability(doctor.id, date, patient.id).closed.type, 'doctor');
  assert.equal(service.doctors().doctors[0].nextSlot, at('2030-06-11', '09:00'));
});

it('öğle arasındaki eski randevu korunur, onaylanamaz ama iptal, tamamlama ve taşıma yapılabilir', async (t) => {
  const { patient, doctor, database } = await setup(t, 'manual');
  const service = new AppointmentService(database);
  const noon = at(date, '12:00');
  const pending = insertVisit(database, patient, doctor, noon, 'pending');
  assert.match((await doctor.change(pending, 'approve').expect(409)).body.message, /öğle arası/);
  assert.equal(row(database, pending).status, 'pending');
  await patient.change(pending, 'withdraw').expect(204);
  await doctor.change(insertVisit(database, patient, doctor, noon), 'cancel').expect(204);
  const moved = insertVisit(database, patient, doctor, noon);
  await move(doctor, moved, later, noon).expect(204);
  const done = insertVisit(database, patient, doctor, noon);
  t.mock.timers.setTime(noon);
  service.transition(doctor.id, 'doctor', done, 'complete');
  assert.equal(row(database, done).status, 'completed');
});

it('gelmedi yalnızca başlamış planlanmış randevuda, yalnızca kendi doktorunca işaretlenir', async (t) => {
  const { patient, doctor, login, database } = await setup(t);
  const second = await login('second', 'doctor');
  await doctor.setFee(500).expect(204);
  await patient.book({ expectedFee: 500 }).expect(201);
  for (const [index, status] of ['pending', 'completed', 'cancelled', 'rejected'].entries()) {
    insertVisit(database, patient, doctor, startsAt - (index + 1) * day, status);
  }
  await doctor.change(1, 'no-show').expect(409);
  t.mock.timers.setTime(startsAt);
  const before = snapshot(database);
  await patient.change(1, 'no-show').expect(403);
  await second.change(1, 'no-show').expect(404);
  for (const id of [2, 3, 4, 5]) await doctor.change(id, 'no-show').expect(409);
  assert.deepEqual(snapshot(database), before);

  await doctor.change(1, 'no-show', { from: startsAt }).expect(204);
  assert.equal(row(database).status, 'no_show');
  assert.deepEqual(all(database, 'appointment_events').at(-1).event_type, 'NO_SHOW');
  const after = snapshot(database);
  for (const action of ['no-show', 'complete', 'cancel', 'approve', 'pay', 'unpay']) await doctor.change(1, action).expect(409);
  await patient.change(1, 'cancel').expect(409);
  await patient.choose('put', '/visits/1/rating', { score: 5 }).expect(409);
  assert.deepEqual(snapshot(database), after);
  assert.equal(all(database, 'ratings').length, 0);

  const { month, today } = new DoctorPanelService(database).summary(doctor.id);
  assert.deepEqual([month.noShow, month.planned, month.paidTotal, month.unpaidTotal], [1, 0, 0, 0]);
  assert.equal(month.weeks.reduce((sum, week) => sum + week.count, 0), month.completed);
  assert.equal(today.find((visit) => visit.id === 1).status, 'no_show');
});

it('eş zamanlı tamamlandı ve gelmedi işaretinden yalnızca biri yazılır', async (t) => {
  const { patient, doctor, database } = await setup(t);
  await patient.book().expect(201);
  t.mock.timers.setTime(startsAt);
  assert.deepEqual(statuses(await Promise.all([doctor.change(1, 'complete'), doctor.change(1, 'no-show')])), [204, 409]);
  assert.equal(all(database, 'appointment_events').filter((event) => ['COMPLETED', 'NO_SHOW'].includes(event.event_type)).length, 1);
});

it('yarınki planlanmış randevu için okununca tek hatırlatma oluşur', async (t) => {
  const { patient, doctor, login, database } = await setup(t);
  const other = await login('other', 'patient');
  const reminders = async (actor) => (await actor.notices()).notifications.filter((item) => item.type === 'REMINDER');
  insertVisit(database, patient, doctor, startsAt);
  const tomorrow = insertVisit(database, patient, doctor, startsAt + day + 15 * halfHour);
  insertVisit(database, patient, doctor, startsAt + 2 * day);
  insertVisit(database, patient, doctor, startsAt + day, 'pending');
  insertVisit(database, patient, doctor, startsAt + day + halfHour, 'cancelled');
  assert.equal(all(database, 'notifications').length, 0);
  assert.deepEqual(await reminders(doctor), []);
  assert.deepEqual(await reminders(other), []);
  assert.equal(all(database, 'notifications').length, 0);

  await Promise.all([patient.notices(), patient.notices()]);
  const [reminder, ...others] = await reminders(patient);
  assert.deepEqual(others, []);
  assert.deepEqual([reminder.appointmentId, reminder.startsAt, reminder.name, reminder.read, reminder.date],
    [tomorrow, startsAt + day + 15 * halfHour, 'doctor', false, null]);
  await patient.read(`/${reminder.id}/read`).expect(204);
  assert.deepEqual((await reminders(patient)).map((item) => [item.id, item.read]), [[reminder.id, true]]);
  await move(doctor, tomorrow, startsAt + day + 10 * halfHour, startsAt + day + 15 * halfHour).expect(204);
  assert.equal((await reminders(patient)).length, 1);
});

it('hatırlatma günü Türkiye saatine göre değişir', async (t) => {
  const { patient, doctor, database } = await setup(t);
  const { AppointmentEventRepository } = await import('../src/database/repositories/appointmentEvent.repository.js');
  const events = new AppointmentEventRepository(database);
  insertVisit(database, patient, doctor, at('2030-06-12', '09:00'));
  const count = () => all(database, 'notifications').length;
  events.remind(patient.id, Date.parse('2030-06-10T23:59:59+03:00'));
  assert.equal(count(), 0);
  events.remind(patient.id, Date.parse('2030-06-11T00:00:00+03:00'));
  events.remind(patient.id, Date.parse('2030-06-11T23:59:59+03:00'));
  assert.equal(count(), 1);
  events.remind(patient.id, Date.parse('2030-06-12T00:00:00+03:00'));
  assert.equal(count(), 1);
});

it('genel bakış yalnızca oturumdaki hastanın randevularını ve favorilerini döndürür', async (t) => {
  const { patient, doctor, login, database } = await setup(t);
  const other = await login('other', 'patient');
  const empty = { name: 'other', next: null, upcoming: 0, pending: 0, completed: 0, favorites: [] };
  insertVisit(database, patient, doctor, later);
  insertVisit(database, patient, doctor, startsAt);
  insertVisit(database, patient, doctor, later + halfHour, 'pending');
  insertVisit(database, patient, doctor, startsAt - day, 'completed');
  insertVisit(database, patient, doctor, startsAt - 2 * day);
  insertVisit(database, patient, doctor, startsAt - 3 * day, 'pending');
  insertVisit(database, patient, doctor, startsAt - 4 * day, 'no_show');
  await patient.choose('put', '/favorites/' + doctor.id).expect(204);
  const overview = async (actor) => {
    const { now, ...data } = (await actor.raw('/api/patient/overview?patientId=2').expect(200)).body;
    assert.equal(now, startsAt - 60000);
    return data;
  };
  assert.deepEqual(await overview(other), empty);
  assert.deepEqual(await overview(patient), {
    name: 'patient', next: { id: 2, startsAt, doctor: 'doctor', specialty: 'Göz' }, upcoming: 2, pending: 1, completed: 1,
    favorites: [{ id: doctor.id, name: 'doctor', specialty: 'Göz', nextSlot: startsAt + halfHour }],
  });
  await doctor.raw('/api/patient/overview').expect(403);
});
