import assert from 'node:assert/strict';
import { it } from 'node:test';
import request from 'supertest';
import { DoctorPanelService } from '../src/services/doctorPanel.service.js';
import { setup, startsAt } from './helpers/clinic.js';

const halfHour = 30 * 60 * 1000;
const summary = '/api/doctor/summary';
const at = (text) => Date.parse(text + ':00+03:00');

// Saat kuralları burada sınanmadığı için kayıtlar doğrudan eklenir.
function adder(database, patient, doctor) {
  const insert = database.prepare(`
    INSERT INTO appointments (patient_id, doctor_id, starts_at, status, fee, paid_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, 1)
  `);
  return (time, status, fee = null, paidAt = null, owner = doctor, visitor = patient) => Number(insert.run(
    visitor.id, owner.id, typeof time === 'number' ? time : at(time), status, fee, paidAt,
  ).lastInsertRowid);
}

it('ay sınırı Türkiye saatine göre hesaplanır', async (t) => {
  const { patient, doctor, database } = await setup(t);
  const add = adder(database, patient, doctor);
  // UTC'ye göre ilki mayısta, sonuncusu haziranda kalır.
  add('2030-06-01T00:00', 'completed', 10);
  add('2030-06-30T23:30', 'completed', 100);
  add('2030-05-31T23:30', 'completed', 1000);
  add('2030-07-01T00:00', 'completed', 10000);
  const read = async (month) => (await doctor.raw(summary + '?month=' + month).expect(200)).body.month;
  assert.deepEqual([(await read('2030-05')).unpaidTotal, (await read('2030-06')).unpaidTotal, (await read('2030-07')).unpaidTotal],
    [1000, 110, 10000]);
  const { weeks } = await read('2030-06');
  assert.deepEqual(weeks.map(({ from, to, count }) => [from, to, count]), [
    ['2030-06-01', '2030-06-02', 1], ['2030-06-03', '2030-06-09', 0], ['2030-06-10', '2030-06-16', 0],
    ['2030-06-17', '2030-06-23', 0], ['2030-06-24', '2030-06-30', 1],
  ]);
  const service = new DoctorPanelService(database);
  for (const [time, month] of [['2030-06-30T23:59', '2030-06'], ['2030-07-01T00:00', '2030-07'], ['2031-01-01T00:00', '2031-01']]) {
    t.mock.timers.setTime(at(time));
    const result = service.summary(doctor.id);
    assert.deepEqual([result.currentMonth, result.month.month], [month, month]);
  }
});

it('haftalar şubatı, yıl sonunu ve altı haftaya yayılan ayı eksiksiz kapsar', async (t) => {
  const { doctor, database } = await setup(t);
  const service = new DoctorPanelService(database);
  for (const [month, count, last] of [['2028-02', 5, '2028-02-29'], ['2027-02', 4, '2027-02-28'], ['2030-12', 6, '2030-12-31']]) {
    const { weeks } = service.summary(doctor.id, month).month;
    assert.deepEqual([weeks.length, weeks[0].from, weeks.at(-1).to], [count, month + '-01', last]);
    for (const [index, week] of weeks.entries()) {
      if (index) assert.equal(Date.parse(week.from) - Date.parse(weeks[index - 1].to), 48 * halfHour);
    }
  }
  for (const month of ['2030-13', '2030-00', '2030-6', '', 'abc', '9999-12', '2030-06-01', ['2030-06']]) {
    assert.throws(() => service.summary(doctor.id, month), { status: 400 });
  }
  await doctor.raw(summary + '?month=2030-13').expect(400);
  await doctor.raw(summary + '?month=2030-06&month=2030-07').expect(400);
});

it('sayılar ve ücret toplamları duruma göre ayrılır, belirtilmemiş ücret toplanmaz', async (t) => {
  const { patient, doctor, database } = await setup(t);
  const add = adder(database, patient, doctor);
  add('2030-06-03T09:00', 'completed', 500, 5);
  add('2030-06-03T10:00', 'completed', 250, 5);
  add('2030-06-04T09:00', 'completed', 700);
  add('2030-06-04T10:00', 'completed', 0);
  add('2030-06-05T09:00', 'completed');
  add('2030-06-05T10:00', 'completed');
  add('2030-06-06T09:00', 'scheduled', 4000);
  add('2030-06-11T09:00', 'scheduled', 8000);
  add('2030-06-12T09:00', 'scheduled');
  add('2030-06-13T09:00', 'cancelled', 9000);
  add('2030-06-13T10:00', 'cancelled', 9000);
  add('2030-06-14T09:00', 'rejected', 9000);
  add('2030-06-05T11:00', 'no_show', 9000);
  add('2030-06-17T09:00', 'pending', 9000);
  add('2030-06-07T09:00', 'pending', 9000);
  const { body } = await doctor.raw(summary).expect(200).expect('Cache-Control', 'no-store');
  const { weeks, ...month } = body.month;
  assert.deepEqual(month, {
    month: '2030-06', completed: 6, planned: 3, waiting: 1, cancelled: 2, rejected: 1, noShow: 1,
    paidTotal: 750, unpaidTotal: 700, withoutFee: 2,
  });
  assert.deepEqual(weeks.map((week) => week.count), [0, 7, 2, 0, 0]);
  assert.equal(body.pending, 1);
});

it('bugün saat sırasıyla gelir, sıradaki randevu ve boş durumlar doğrudur', async (t) => {
  const { patient, doctor, login, database } = await setup(t);
  const empty = (await doctor.raw(summary).expect(200)).body;
  assert.deepEqual([empty.hasAppointments, empty.pending, empty.next, empty.today], [false, 0, null, []]);
  assert.ok(empty.month.weeks.every((week) => week.count === 0));

  const add = adder(database, patient, doctor);
  const later = add('2030-06-10T15:00', 'pending');
  const next = add('2030-06-10T11:00', 'scheduled');
  const done = add('2030-06-10T00:00', 'completed');
  add('2030-06-10T08:00', 'pending');
  add('2030-06-10T12:00', 'cancelled');
  add('2030-06-10T12:30', 'rejected');
  add('2030-06-09T23:30', 'completed');
  add('2030-06-11T00:00', 'scheduled');
  const { body } = await doctor.raw(summary).expect(200);
  assert.equal(body.hasAppointments, true);
  assert.deepEqual(body.today.map((item) => item.id), [done, next, later]);
  assert.deepEqual(body.next, { id: next, startsAt: at('2030-06-10T11:00'), status: 'scheduled', patient: 'patient' });
  assert.equal(body.pending, 1);
  const other = await login('second', 'doctor');
  assert.equal((await other.raw(summary)).body.hasAppointments, false);
});

it('başka doktorun randevuları özete ve önceki randevulara karışmaz', async (t) => {
  const { patient, doctor, login, database } = await setup(t);
  const other = await login('second', 'doctor');
  const stranger = await login('other', 'patient');
  const add = adder(database, patient, doctor);
  const own = [add('2030-06-03T09:00', 'completed', 100), add('2030-06-04T09:00', 'cancelled'), add('2030-06-10T10:00', 'scheduled')];
  add('2030-06-05T09:00', 'completed', 5000, 5, other);
  add('2030-06-10T11:00', 'scheduled', 5000, null, other);
  add('2030-06-10T12:00', 'pending', 5000, null, other);
  add('2030-06-02T09:00', 'completed', 1, null, doctor, stranger);
  add('2030-06-12T09:00', 'scheduled', null, null, doctor);
  const { body } = await doctor.raw(summary + '?month=2030-06&doctorId=' + other.id).expect(200);
  assert.deepEqual([body.month.completed, body.month.planned, body.month.paidTotal, body.month.unpaidTotal, body.pending], [2, 2, 0, 101, 0]);
  assert.deepEqual(body.today.map((item) => item.id), [own[2]]);

  const { body: visit } = await doctor.raw('/api/doctor/visits/' + own[2]).expect(200);
  assert.deepEqual(visit, {
    note: null, previousTotal: 2,
    previous: [{ startsAt: at('2030-06-04T09:00'), status: 'cancelled' }, { startsAt: at('2030-06-03T09:00'), status: 'completed' }],
  });
  assert.equal((await doctor.raw('/api/doctor/visits/' + own[0])).body.previousTotal, 0);
});

it('önceki randevuların en yeni 10 tanesi ve toplamı döner', async (t) => {
  const { patient, doctor, database } = await setup(t);
  const add = adder(database, patient, doctor);
  for (let index = 1; index <= 12; index += 1) add(startsAt - index * 48 * halfHour, 'completed');
  const { body } = await doctor.raw('/api/doctor/visits/' + add(startsAt, 'scheduled')).expect(200);
  assert.equal(body.previousTotal, 12);
  assert.deepEqual(body.previous.map((item) => item.startsAt), Array.from({ length: 10 }, (_, index) => startsAt - (index + 1) * 48 * halfHour));
});

it('hasta ve oturumsuz istek özet, önceki randevu ve not uçlarına erişemez', async (t) => {
  const { app, patient, doctor, database } = await setup(t);
  const id = adder(database, patient, doctor)(startsAt, 'scheduled');
  await doctor.note(id, 'Demo').expect(200);
  for (const path of [summary, summary + '?month=2030-06', '/api/doctor/visits/' + id]) {
    assert.deepEqual((await patient.raw(path).expect(403)).body, { success: false });
    await request(app).get(path).expect(401);
  }
  for (const value of ['Değişti', null]) await patient.note(id, value).expect(403);
  await request(app).patch(`/api/doctor/visits/${id}/note`).send({ note: null }).expect(401);
  await doctor.note(id, 'x').unset('X-CSRF-Token').expect(403);
  await doctor.note(id, 'x').set('Origin', 'https://other.test').expect(403);
  assert.deepEqual(database.prepare('SELECT appointment_id AS id, note FROM doctor_notes').all(), [{ id, note: 'Demo' }]);
});

it('doktor notunu yazar, düzenler, siler; başka doktor okuyamaz ve değiştiremez', async (t) => {
  const { patient, doctor, login, database } = await setup(t);
  const other = await login('second', 'doctor');
  const add = adder(database, patient, doctor);
  const id = add(startsAt, 'scheduled');
  const foreign = add(startsAt + halfHour, 'scheduled', null, null, other);
  const read = async (user, visit = id) => (await user.raw('/api/doctor/visits/' + visit).expect(200)).body.note;
  const text = '<b>Kalın</b>\n"satır" \'; DROP TABLE users; --';
  assert.deepEqual((await doctor.note(id, `  ${text.replace('\n', '\r\n')}  `).expect(200)).body, { note: text });
  assert.equal(await read(doctor), text);
  assert.deepEqual((await other.raw('/api/doctor/visits/' + id).expect(404)).body, { message: 'Randevu bulunamadı.' });
  for (const value of ['Değişti', null, '']) await other.note(id, value).expect(404);
  await other.note(foreign, 'Diğer not').expect(200);
  assert.deepEqual([await read(doctor), await read(other, foreign)], [text, 'Diğer not']);
  await doctor.note(id, 'Yeni not').expect(200);
  assert.equal(await read(doctor), 'Yeni not');
  await doctor.note(id, null).expect(200);
  assert.equal(await read(doctor), null);
  await doctor.note(id, null).expect(200);
  assert.deepEqual(database.prepare('SELECT appointment_id FROM doctor_notes').pluck().all(), [foreign]);
  await doctor.note('abc', 'x').expect(400);
  await doctor.note(999, 'x').expect(404);
});

it('not en fazla 500 karakterdir, geçersiz not eskisini değiştirmez', async (t) => {
  const { patient, doctor, database } = await setup(t);
  const id = adder(database, patient, doctor)(startsAt, 'scheduled');
  await doctor.note(id, 'ş'.repeat(500)).expect(200);
  for (const value of ['ş'.repeat(501), '', '   \n', undefined, 5, {}, ['a'], true, 'a\u0000b', 'a\u001bb']) {
    await doctor.note(id, value).expect(400);
  }
  assert.equal((await doctor.raw('/api/doctor/visits/' + id)).body.note, 'ş'.repeat(500));
});

it('not hastaya dönen hiçbir yanıtta, bildirimde, harekette veya logda bulunmaz', async (t) => {
  const { app, patient, doctor, login, database } = await setup(t, 'manual');
  const logs = [];
  for (const method of ['log', 'info', 'warn', 'error']) t.mock.method(console, method, (...values) => logs.push(values.join(' ')));
  const secret = 'GIZLINOT';
  await patient.book().expect(201);
  await patient.book({ startsAt: startsAt + halfHour }).expect(201);
  const step = (id) => doctor.note(id, secret + id).expect(200);
  const responses = [];
  async function scan(user) {
    for (const path of ['/api/appointments', '/api/appointments/1', '/api/appointments/2', '/api/appointments/1/calendar.ics',
      '/api/appointments/doctors', `/api/appointments/availability?doctorId=${doctor.id}&date=2030-06-10`, '/api/departments',
      '/api/notifications', '/api/auth/profile', '/api/auth/security-events', '/api/auth/sessions', '/api/passkeys',
      '/api/doctor/visits/1', summary]) {
      const response = await user.raw(path);
      responses.push(response.status);
      assert.equal((response.text + JSON.stringify(response.headers)).includes(secret), false, path);
    }
  }
  await step(1);
  await step(2);
  const stranger = await login('other', 'patient');
  for (const change of [() => doctor.change(1, 'approve'), () => doctor.change(2, 'reject', { reason: 'Demo' }),
    () => doctor.change(1, 'reschedule', { from: startsAt, startsAt: startsAt + 2 * halfHour }), () => patient.change(1, 'cancel')]) {
    await change().expect(204);
    await step(1);
    await scan(patient);
  }
  await scan(stranger);
  assert.ok(responses.includes(200) && responses.includes(403));
  // Doktorun ortak uçları da notu taşımaz, bu yanıtlar fişin ve .ics dosyasının kaynağıdır.
  for (const path of ['', '/1']) assert.equal((await doctor.get(path).expect(200)).text.includes(secret), false);
  assert.equal((await doctor.notices()).notifications.length > 0, true);
  for (const { name } of database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name <> 'doctor_notes'").all()) {
    assert.equal(JSON.stringify(database.prepare(`SELECT * FROM ${name}`).all()).includes(secret), false, name);
  }
  database.exec("CREATE TRIGGER fail_note BEFORE UPDATE ON doctor_notes BEGIN SELECT RAISE(ABORT, 'test'); END");
  assert.equal((await doctor.note(1, secret + ' yeni').expect(500)).text.includes(secret), false);
  await doctor.note(1, secret + 'x'.repeat(500)).expect(400);
  assert.ok(logs.length > 0 && !logs.join('\n').includes(secret));
  assert.ok(app);
});
