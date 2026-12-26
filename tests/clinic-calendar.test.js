import assert from 'node:assert/strict';
import { it } from 'node:test';
import request from 'supertest';
import { AppointmentService } from '../src/services/appointment.service.js';
import { bookingClosure, bookingDates, clinicClosure } from '../src/services/clinicCalendar.js';
import { base, date, setup, startsAt } from './helpers/clinic.js';

// Bütün testler 10 Haziran 2030 Pazartesi 08.59'a sabitlenir, çalıştırıldıkları güne bağlı değildir.
const halfHour = 30 * 60 * 1000;
const at = (day, time = '09:00') => Date.parse(`${day}T${time}:00+03:00`);
const saturday = '2030-06-15';
const sunday = '2030-06-16';
const holiday = '2030-07-15';
const lastDay = '2030-08-09';
const tooLate = '2030-08-12';
const rows = (database) => database.prepare('SELECT * FROM appointments ORDER BY id').all();
const blocks = (database) => database.prepare('SELECT doctor_id, starts_at FROM doctor_blocks ORDER BY starts_at').all();
const statuses = (results) => results.map((result) => result.status).sort();
const move = (actor, id, to, from = startsAt) => actor.change(id, 'reschedule', { from, startsAt: to });

function insert(database, patient, doctor, time, status) {
  return Number(database.prepare(`
    INSERT INTO appointments (patient_id, doctor_id, starts_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)
  `).run(patient.id, doctor.id, time, status).lastInsertRowid);
}

it('hafta sonu ve yedi sabit resmî tatil her yıl kapalıdır', () => {
  for (const year of [2026, 2027, 2028, 2030]) {
    for (const day of ['01-01', '04-23', '05-01', '05-19', '07-15', '08-30', '10-29']) {
      assert.equal(clinicClosure(`${year}-${day}`).type, 'holiday');
    }
  }
  assert.equal(clinicClosure(saturday).type, 'weekend');
  assert.equal(clinicClosure(sunday).type, 'weekend');
  for (const day of ['2030-06-14', '2030-06-17', '2026-12-31', '2028-02-29']) assert.equal(clinicClosure(day), null);
});

it('60 gün sınırı Türkiye gününe göre hesaplanır ve son günü kapsar', () => {
  for (const time of ['00:00', '08:00', '23:59']) {
    const now = at('2030-06-13', time);
    assert.equal(bookingClosure('2030-08-12', now), null);
    assert.equal(bookingClosure('2030-08-13', now).type, 'limit');
    assert.equal(bookingDates(now).length, 61);
    assert.equal(bookingDates(now)[0], '2030-06-13');
  }
});

it('hafta sonu, tatil ve 60 günden sonrası için randevu alınamaz ve taşınamaz', async (t) => {
  const { patient, doctor, database } = await setup(t);
  for (const day of [saturday, sunday, holiday, tooLate]) await patient.book({ startsAt: at(day) }).expect(400);
  assert.equal(rows(database).length, 0);
  await patient.book({ startsAt: at(lastDay) }).expect(201);
  await patient.book().expect(201);
  for (const day of [saturday, sunday, holiday, tooLate]) await move(doctor, 2, at(day)).expect(400);
  await move(doctor, 2, at(lastDay, '16:30')).expect(204);
  assert.deepEqual(rows(database).map((row) => row.starts_at), [at(lastDay), at(lastDay, '16:30')]);
});

it('kapalı gün uygunlukta nedeniyle döner ve saat içermez', async (t) => {
  const { patient, doctor } = await setup(t);
  await patient.book().expect(201);
  const read = async (actor, path, day) => (await actor.get(path + 'date=' + day).expect(200)).body;
  for (const [actor, path] of [[patient, `/availability?doctorId=${doctor.id}&`], [doctor, '/1/availability?']]) {
    for (const [day, type] of [[saturday, 'weekend'], [holiday, 'holiday'], [tooLate, 'limit']]) {
      const body = await read(actor, path, day);
      assert.deepEqual([body.slots, body.allSlots, body.closed.type], [[], [], type]);
    }
    const { days, closed } = await read(actor, path, date);
    assert.equal(closed, null);
    assert.equal(days.length, 61);
    assert.deepEqual([days[0].date, days.at(-1).date], [date, lastDay]);
    assert.equal(days.find((day) => day.date === holiday).closed.reason, 'Resmî tatil: Demokrasi ve Millî Birlik Günü');
  }
});

it('en yakın uygun saat hafta sonunu, kapalı saatleri ve 60 gün sınırını atlar', async (t) => {
  const { doctor, database } = await setup(t);
  const service = new AppointmentService(database);
  const next = () => service.doctors().doctors[0].nextSlot;
  t.mock.timers.setTime(at('2030-06-14', '16:30'));
  assert.equal(next(), at('2030-06-17'));
  service.closeTimes(doctor.id, { startsAt: at('2030-06-17') });
  assert.equal(next(), at('2030-06-17', '09:30'));
  service.closeTimes(doctor.id, { date: '2030-06-17' });
  assert.equal(next(), at('2030-06-18'));
  t.mock.timers.setTime(at('2030-07-12', '16:45'));
  assert.equal(next(), at('2030-07-16'));
  for (const day of bookingDates(Date.now())) {
    if (!clinicClosure(day) && day > '2030-07-12') service.closeTimes(doctor.id, { date: day });
  }
  assert.equal(next(), null);
});

it('hafta sonunda da çalışır: cumartesi bugün kapalıdır, pazartesi alınabilir', async (t) => {
  const { patient, doctor, database } = await setup(t);
  const service = new AppointmentService(database);
  t.mock.timers.setTime(at(saturday, '10:00'));
  assert.equal(service.availability(doctor.id, saturday).closed.type, 'weekend');
  assert.throws(() => service.book(patient.id, { doctorId: doctor.id, startsAt: at(saturday, '11:00'), visitType: 'first', expectedFee: null }), { status: 400 });
  assert.equal(service.book(patient.id, { doctorId: doctor.id, startsAt: at('2030-06-17'), visitType: 'first', expectedFee: null }).status, 'scheduled');
});

it('kapalı saat alınamaz, taşınamaz ve açılınca yeniden alınabilir', async (t) => {
  const { patient, doctor, login, database } = await setup(t);
  const other = await login('second', 'doctor');
  const closedTime = startsAt + halfHour;
  await doctor.close({ startsAt: closedTime }).expect(204);
  await doctor.close({ startsAt: closedTime }).expect(204);
  assert.deepEqual(blocks(database), [{ doctor_id: doctor.id, starts_at: closedTime }]);

  const { slots, closedSlots } = (await patient.get(`/availability?doctorId=${doctor.id}&date=${date}`)).body;
  assert.deepEqual([slots.includes(closedTime), closedSlots], [false, [closedTime]]);
  await patient.book({ startsAt: closedTime }).expect(409);
  await patient.book().expect(201);
  await move(doctor, 1, closedTime).expect(409);
  await patient.book({ doctorId: other.id, startsAt: closedTime }).expect(201);

  await doctor.open({ startsAt: closedTime }).expect(204);
  await doctor.open({ startsAt: closedTime }).expect(409);
  assert.deepEqual(blocks(database), []);
  await move(doctor, 1, closedTime).expect(409);
  await patient.change(2, 'cancel').expect(204);
  await move(doctor, 1, closedTime).expect(204);
});

it('tam gün kapatma kalan saatleri kapatır, gün nedeniyle görünür ve yeniden açılır', async (t) => {
  const { patient, doctor, database } = await setup(t);
  await doctor.close({ startsAt: at('2030-06-11', '10:00') }).expect(204);
  await doctor.close({ date: '2030-06-11' }).expect(204);
  assert.equal(blocks(database).length, 14);
  const { body } = await patient.get(`/availability?doctorId=${doctor.id}&date=2030-06-11`).expect(200);
  assert.equal(body.closed.type, 'doctor');
  await patient.book({ startsAt: at('2030-06-11', '13:00') }).expect(409);
  await doctor.open({ date: '2030-06-11' }).expect(204);
  assert.equal(blocks(database).length, 0);
  await patient.book({ startsAt: at('2030-06-11', '13:00') }).expect(201);
});

it('bekleyen veya planlanan randevusu olan saat ve gün kapatılamaz', async (t) => {
  for (const mode of ['manual', 'auto']) {
    await t.test(mode, async (sub) => {
      const { patient, doctor, database } = await setup(sub, mode);
      await patient.book().expect(201);
      const { body } = await doctor.close({ startsAt }).expect(409);
      assert.match(body.message, /bekleyen veya planlanan bir randevu var/);
      assert.match((await doctor.close({ date }).expect(409)).body.message, /1 randevu var/);
      assert.deepEqual(blocks(database), []);
      await doctor.change(1, mode === 'manual' ? 'reject' : 'cancel').expect(204);
      await doctor.close({ startsAt }).expect(204);
      await doctor.close({ date }).expect(204);
      assert.equal(blocks(database).length, 14);
    });
  }
});

it('geçersiz, geçmiş ve klinik zaten kapalıyken kapatma isteği reddedilir', async (t) => {
  const { doctor, database } = await setup(t);
  const invalid = [{}, { startsAt, date }, { startsAt: startsAt + 1 }, { startsAt: startsAt - 24 * 60 * 60 * 1000 },
    { startsAt: at(date, '17:00') }, { startsAt: null }, { date: '2030-02-30' }, { date: '2030-06-07' },
    { date: saturday }, { startsAt: at(holiday) }, { date: 5 }];
  for (const target of invalid) await doctor.close(target).expect(400);
  assert.deepEqual(blocks(database), []);
});

it('doktor yalnızca kendi takvimini görür ve değiştirir, hasta erişemez', async (t) => {
  const { app, patient, doctor, login, database } = await setup(t);
  const other = await login('second', 'doctor');
  await doctor.close({ startsAt }).expect(204);
  await other.close({ startsAt: startsAt + halfHour, doctorId: doctor.id }).expect(403);
  await other.open({ startsAt, doctorId: doctor.id }).expect(403);
  await other.open({ startsAt }).expect(409);
  assert.deepEqual(blocks(database), [{ doctor_id: doctor.id, starts_at: startsAt }]);

  const calendar = async (actor) => (await actor.get(`/calendar?from=${date}&days=7&doctorId=${doctor.id}`).expect(200)).body;
  assert.deepEqual((await calendar(doctor)).days[0].closedSlots, [startsAt]);
  assert.deepEqual((await calendar(other)).days[0].closedSlots, []);
  assert.deepEqual((await calendar(doctor)).days.map((day) => day.closed?.type ?? null),
    [null, null, null, null, null, 'weekend', 'weekend']);
  for (const query of ['', '?from=2030-02-30&days=7', `?from=${date}&days=30`]) await doctor.get('/calendar' + query).expect(400);

  await patient.get(`/calendar?from=${date}&days=7`).expect(403);
  await patient.close({ startsAt }).expect(403);
  await doctor.close({ startsAt }).unset('X-CSRF-Token').expect(403);
  await doctor.open({ startsAt }).set('Origin', 'https://other.test').expect(403);
  await request(app).get(base + '/calendar').expect(401);
  await request(app).patch(base + '/calendar/close').send({ startsAt }).expect(401);
  assert.equal(blocks(database).length, 1);
});

it('eş zamanlı kapatma ve randevu isteğinden yalnızca biri başarılı olur', async (t) => {
  const { patient, doctor, database } = await setup(t);
  const book = (time) => () => patient.book({ startsAt: time });
  const close = (time) => () => doctor.close({ startsAt: time });
  const cases = [
    [startsAt, [book(startsAt), close(startsAt)]],
    [startsAt + halfHour, [close(startsAt + halfHour), book(startsAt + halfHour)]],
    [at('2030-06-11'), [() => doctor.close({ date: '2030-06-11' }), book(at('2030-06-11'))]],
    [at('2030-06-12'), [book(at('2030-06-12')), () => doctor.close({ date: '2030-06-12' })]],
  ];
  for (const [time, requests] of cases) {
    const results = await Promise.all(requests.map((send) => send()));
    assert.equal(results.filter((result) => result.status < 300).length, 1);
    assert.equal(results.filter((result) => result.status === 409).length, 1);
    const booked = rows(database).filter((row) => row.starts_at === time).length;
    const closed = blocks(database).filter((row) => row.starts_at === time).length;
    assert.equal(booked + closed, 1);
  }
});

it('eş zamanlı kapatma ve taşımadan yalnızca biri başarılı olur', async (t) => {
  const { patient, doctor, database } = await setup(t);
  await patient.book().expect(201);
  const target = startsAt + 2 * halfHour;
  assert.deepEqual(statuses(await Promise.all([move(doctor, 1, target), doctor.close({ startsAt: target })])), [204, 409]);
  assert.equal(rows(database).filter((row) => row.starts_at === target).length + blocks(database).length, 1);
});

it('kuraldan önce alınmış randevular korunur, iptal ve tamamlama yapılabilir', async (t) => {
  const { patient, doctor, database } = await setup(t, 'manual');
  insert(database, patient, doctor, at(saturday), 'pending');
  insert(database, patient, doctor, at(tooLate), 'pending');
  insert(database, patient, doctor, at(holiday), 'scheduled');
  insert(database, patient, doctor, at(sunday), 'scheduled');
  insert(database, patient, doctor, startsAt - 9 * 24 * 60 * 60 * 1000, 'scheduled');
  assert.equal((await patient.get().expect(200)).body.appointments.length, 5);

  assert.match((await doctor.change(1, 'approve').expect(409)).body.message, /hafta sonu/);
  assert.match((await doctor.change(2, 'approve').expect(409)).body.message, /60 gün/);
  assert.deepEqual(rows(database).slice(1, 3).map((row) => row.status), ['pending', 'scheduled']);
  await doctor.change(1, 'reject').expect(204);
  await patient.change(2, 'withdraw').expect(204);
  await doctor.change(3, 'cancel').expect(204);
  await move(doctor, 4, at('2030-06-17'), at(sunday)).expect(204);
  await patient.change(4, 'cancel').expect(204);
  await doctor.change(5, 'complete').expect(204);
  assert.equal(rows(database).length, 5);
});

it('randevu nedeni yalnızca randevunun hastasına ve doktoruna döner', async (t) => {
  const { app, patient, doctor, login, database } = await setup(t);
  const otherDoctor = await login('second', 'doctor');
  const otherPatient = await login('other', 'patient');
  const secret = '<b>Demo</b> kontrol muayenesi';
  const logs = [];
  for (const method of ['log', 'error', 'warn', 'info']) t.mock.method(console, method, (...values) => logs.push(values.join(' ')));
  const booked = await patient.book({ visitReason: `  ${secret} ` }).expect(201);
  assert.equal(booked.body.visitReason, undefined);
  assert.equal(rows(database)[0].visit_reason, secret);
  for (const owner of [patient, doctor]) assert.equal((await owner.get()).body.appointments[0].visitReason, secret);

  const availability = `/availability?doctorId=${doctor.id}&date=${date}`;
  const responses = [
    await otherDoctor.get(), await otherPatient.get(), await otherPatient.get('/doctors'), await otherPatient.get(availability),
    await otherDoctor.get(`/calendar?from=${date}&days=7`), await otherDoctor.get('/1/availability?date=' + date),
    await otherPatient.book(), await otherPatient.change(1, 'cancel'), await otherDoctor.change(1, 'cancel'),
    await request(app).get(base), await request(app).get('/api/departments'),
  ];
  for (const response of responses) assert.equal(response.text.includes('kontrol muayenesi'), false);
  const events = JSON.stringify(database.prepare('SELECT * FROM security_events').all());
  assert.equal(events.includes('kontrol muayenesi') || logs.join().includes('kontrol muayenesi'), false);
});

it('randevu nedeni isteğe bağlıdır, uzun veya çok satırlı metin reddedilir', async (t) => {
  const { patient, database } = await setup(t);
  for (const visitReason of ['x'.repeat(201), 'bir\niki', 5, {}]) await patient.book({ visitReason }).expect(400);
  assert.equal(rows(database).length, 0);
  await patient.book({ visitReason: '   ' }).expect(201);
  await patient.book({ startsAt: startsAt + halfHour, visitReason: 'ğ'.repeat(200) }).expect(201);
  assert.deepEqual(rows(database).map((row) => row.visit_reason?.length ?? null), [null, 200]);
});
