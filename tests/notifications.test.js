import assert from 'node:assert/strict';
import { it } from 'node:test';
import request from 'supertest';
import { setup, startsAt } from './helpers/clinic.js';

const halfHour = 30 * 60 * 1000;
const minute = 60 * 1000;
const list = '/api/notifications';
const count = (database, table) => database.prepare(`SELECT count(*) FROM ${table}`).pluck().get();
const types = async (user) => (await user.notices()).notifications.map((entry) => entry.type);
const movements = async (user, id = 1) => (await user.get('/' + id).expect(200)).body.events
  .map(({ type, actor }) => type + ' ' + actor);

function insertVisit(database, patient, doctor, status, time) {
  return Number(database.prepare(`
    INSERT INTO appointments (patient_id, doctor_id, starts_at, status, fee, created_at, updated_at)
    VALUES (?, ?, ?, ?, 500, 1, 1)
  `).run(patient.id, doctor.id, time, status).lastInsertRowid);
}

it('her olay yalnızca karşı tarafa tek bildirim gönderir', async (t) => {
  const { patient, doctor, login, database } = await setup(t, 'manual');
  const strangers = [await login('second', 'doctor'), await login('other', 'patient')];
  const book = async (offset) => (await patient.book({ startsAt: startsAt + offset * halfHour }).expect(201)).body.id;
  const steps = [
    ['book', 0, doctor, 'REQUESTED'],
    ['approve', 1, patient, 'APPROVED'],
    ['reject', 1, patient, 'REJECTED'],
    ['withdraw', 1, doctor, 'WITHDRAWN', patient],
    ['cancel', 2, patient, 'CANCELLED'],
    ['cancel', 2, doctor, 'CANCELLED', patient],
    ['reschedule', 2, patient, 'RESCHEDULED'],
  ];
  let visits = 0;
  // Öğle arasına denk gelmemesi için son randevular 13.00'ten başlar.
  const slotOf = (index) => (index < 6 ? index : index + 2);
  for (const [action, prepare, target, type, actor = doctor] of steps) {
    let id;
    const offset = slotOf(visits++);
    if (prepare) id = await book(offset);
    if (prepare === 2) await doctor.change(id, 'approve').expect(204);
    const other = target === doctor ? patient : doctor;
    const before = [(await target.notices()).unread, (await other.notices()).unread];
    if (action === 'book') id = await book(offset);
    else {
      const data = action === 'reschedule'
        ? { from: startsAt + offset * halfHour, startsAt: startsAt + 12 * halfHour } : { reason: 'Gizli neden' };
      await actor.change(id, action, data).expect(204);
    }
    const { unread, notifications } = await target.notices();
    assert.deepEqual([unread, (await other.notices()).unread], [before[0] + 1, before[1]], action);
    assert.deepEqual([notifications[0].type, notifications[0].appointmentId, notifications[0].read], [type, id, false]);
    assert.equal(notifications[0].name, other === doctor ? 'doctor' : 'patient');
  }
  const [moved] = (await patient.notices()).notifications;
  assert.deepEqual([moved.previousStartsAt, moved.startsAt], [startsAt + 8 * halfHour, startsAt + 12 * halfHour]);
  for (const stranger of strangers) assert.deepEqual(await stranger.notices(), { unread: 0, notifications: [] });
  assert.equal(count(database, 'notifications'), count(database, 'appointment_events'));
});

it('otomatik onaylı doktora yalnızca yeni randevu bildirimi gider', async (t) => {
  const { patient, doctor } = await setup(t);
  await patient.book().expect(201);
  assert.deepEqual([await types(doctor), await types(patient)], [['BOOKED'], []]);
  assert.deepEqual(await movements(patient), ['REQUESTED patient', 'APPROVED system']);
});

it('hareketler sırayla, zaman ve yapan rolle yalnızca randevunun taraflarına görünür', async (t) => {
  const { patient, doctor, login, database } = await setup(t, 'manual');
  const strangers = [await login('second', 'doctor'), await login('other', 'patient')];
  await doctor.setFee(500).expect(204);
  await patient.book({ expectedFee: 500 }).expect(201);
  await doctor.change(1, 'approve').expect(204);
  await doctor.change(1, 'reschedule', { from: startsAt, startsAt: startsAt + halfHour }).expect(204);
  // Oturumlar 30 dakikada dolmasın diye arada bir istek yapılır.
  t.mock.timers.setTime(startsAt + 15 * minute);
  for (const user of [patient, doctor, ...strangers]) await user.get().expect(200);
  t.mock.timers.setTime(startsAt + halfHour);
  for (const action of ['complete', 'pay', 'unpay']) await doctor.change(1, action).expect(204);
  const expected = ['REQUESTED patient', 'APPROVED doctor', 'RESCHEDULED doctor', 'COMPLETED doctor', 'PAID doctor', 'UNPAID doctor'];
  for (const owner of [patient, doctor]) assert.deepEqual(await movements(owner), expected);
  const { events, historySince } = (await patient.get('/1')).body;
  assert.equal(historySince, null);
  assert.deepEqual([events[2].previousStartsAt, events[2].startsAt, events[2].createdAt], [startsAt, startsAt + halfHour, startsAt - minute]);
  assert.equal(events[3].createdAt, startsAt + halfHour);
  for (const stranger of strangers) assert.deepEqual((await stranger.get('/1').expect(404)).body, { message: 'Randevu bulunamadı.' });
  // Tamamlama ve ödeme bildirim üretmez.
  assert.deepEqual([await types(patient), await types(doctor)], [['RESCHEDULED', 'APPROVED'], ['REQUESTED']]);
  assert.equal(count(database, 'notifications'), 3);
});

it('eski randevuda geçmiş uydurulmaz, kaydın başladığı zaman bildirilir', async (t) => {
  const { patient, doctor, database } = await setup(t);
  const since = database.prepare('SELECT applied_at FROM schema_migrations WHERE version = 11').pluck().get();
  const id = insertVisit(database, patient, doctor, 'scheduled', startsAt);
  const before = (await patient.get('/' + id)).body;
  assert.deepEqual([before.events, before.historySince], [[], since]);
  await patient.change(id, 'cancel').expect(204);
  const after = (await patient.get('/' + id)).body;
  assert.deepEqual([after.events.map((entry) => entry.type), after.historySince], [['CANCELLED'], since]);
  assert.deepEqual(await types(doctor), ['CANCELLED']);
});

it('kullanıcı yalnızca kendi bildirimini okundu yapar', async (t) => {
  const { app, patient, doctor, login, database } = await setup(t, 'manual');
  const other = await login('second', 'doctor');
  await patient.book().expect(201);
  const [{ id }] = (await doctor.notices()).notifications;
  const readAt = () => database.prepare('SELECT read_at FROM notifications WHERE id = ?').pluck().get(id);
  for (const stranger of [patient, other]) {
    assert.deepEqual((await stranger.read(`/${id}/read`).expect(404)).body, (await stranger.read('/999/read').expect(404)).body);
    await stranger.read('/read-all', { upTo: 999 }).expect(204);
  }
  await doctor.read(`/${id}/read`).unset('X-CSRF-Token').expect(403);
  await doctor.read(`/${id}/read`).set('Origin', 'https://other.test').expect(403);
  await doctor.read('/read-all', { upTo: id }).unset('X-CSRF-Token').expect(403);
  await doctor.read('/read-all', { upTo: id }).set('Origin', 'https://other.test').expect(403);
  await request(app).get(list).expect(401);
  await request(app).patch(`${list}/${id}/read`).send({}).expect(401);
  await doctor.read('/abc/read').expect(400);
  assert.equal(readAt(), null);

  await doctor.read(`/${id}/read`).expect(204);
  assert.equal(readAt(), startsAt - minute);
  t.mock.timers.tick(1000);
  await doctor.read(`/${id}/read`).expect(204);
  assert.equal(readAt(), startsAt - minute);
  const { unread, notifications } = await doctor.notices();
  assert.deepEqual([unread, notifications[0].read], [0, true]);
});

it('tümünü okundu yap, listeden sonra gelen bildirimi okundu saymaz', async (t) => {
  const { patient, doctor } = await setup(t, 'manual');
  for (const offset of [0, 1]) await patient.book({ startsAt: startsAt + offset * halfHour }).expect(201);
  const upTo = (await doctor.notices()).notifications[0].id;
  await patient.book({ startsAt: startsAt + 2 * halfHour }).expect(201);
  for (const invalid of [undefined, '2', 0, -1, 1.5, null]) await doctor.read('/read-all', { upTo: invalid }).expect(400);
  assert.equal((await doctor.notices()).unread, 3);
  await doctor.read('/read-all', { upTo }).expect(204);
  assert.deepEqual((await doctor.notices()).notifications.map((entry) => entry.read), [false, true, true]);
});

it('liste en yeni 50 bildirimi, sayaç bütün okunmamışları gösterir', async (t) => {
  const { patient, doctor, database } = await setup(t);
  const id = insertVisit(database, patient, doctor, 'pending', startsAt);
  for (let index = 1; index <= 55; index += 1) {
    database.prepare(`INSERT INTO appointment_events (id, appointment_id, event_type, actor, starts_at, created_at)
      VALUES (?, ?, 'REQUESTED', 'patient', ?, ?)`).run(index, id, startsAt, index);
    database.prepare('INSERT INTO notifications (id, user_id, event_id) VALUES (?, ?, ?)').run(index, doctor.id, index);
  }
  const { unread, notifications } = await doctor.notices();
  assert.equal(unread, 55);
  assert.deepEqual(notifications.map((entry) => entry.id), Array.from({ length: 50 }, (_, index) => 55 - index));
});

it('eş zamanlı onay ve geri çekmede yalnızca kazanan işlem kayıt ve bildirim üretir', async (t) => {
  const { patient, doctor, database } = await setup(t, 'manual');
  for (const order of [0, 1]) {
    const { id } = (await patient.book({ startsAt: startsAt + order * halfHour }).expect(201)).body;
    const before = [count(database, 'appointment_events'), count(database, 'notifications')];
    const calls = [() => doctor.change(id, 'approve'), () => patient.change(id, 'withdraw')];
    if (order) calls.reverse();
    const results = await Promise.all(calls.map((call) => call()));
    assert.deepEqual(results.map((result) => result.status).sort(), [204, 409]);
    assert.deepEqual([count(database, 'appointment_events'), count(database, 'notifications')], before.map((value) => value + 1));
    const status = database.prepare('SELECT status FROM appointments WHERE id = ?').pluck().get(id);
    assert.equal((await movements(patient, id)).at(-1), status === 'scheduled' ? 'APPROVED doctor' : 'WITHDRAWN patient');
  }
});

it('aynı onay ve aynı saate talep tekrarlanınca ikinci kayıt oluşmaz', async (t) => {
  const { patient, doctor, login, database } = await setup(t, 'manual');
  const other = await login('other', 'patient');
  const booked = await Promise.all([patient.book(), other.book()]);
  assert.deepEqual(booked.map((result) => result.status).sort(), [201, 409]);
  assert.deepEqual([count(database, 'appointment_events'), count(database, 'notifications')], [1, 1]);
  const approved = await Promise.all([doctor.change(1, 'approve'), doctor.change(1, 'approve')]);
  assert.deepEqual(approved.map((result) => result.status).sort(), [204, 409]);
  assert.deepEqual([count(database, 'appointment_events'), count(database, 'notifications')], [2, 2]);
});

it('bildirim yazılamazsa randevu değişikliği ve hareket de geri alınır', async (t) => {
  const { patient, doctor, database } = await setup(t, 'manual');
  t.mock.method(console, 'error', () => {});
  await patient.book().expect(201);
  await patient.book({ startsAt: startsAt + halfHour }).expect(201);
  await doctor.change(2, 'approve').expect(204);
  const read = () => ['appointments', 'appointment_events', 'notifications']
    .map((table) => database.prepare(`SELECT * FROM ${table} ORDER BY id`).all());
  const before = read();
  for (const table of ['notifications', 'appointment_events']) {
    database.exec(`CREATE TRIGGER fail_write BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT, 'test'); END`);
    await patient.book({ startsAt: startsAt + 2 * halfHour }).expect(500);
    for (const action of ['approve', 'reject']) await doctor.change(1, action).expect(500);
    await patient.change(1, 'withdraw').expect(500);
    for (const actor of [doctor, patient]) await actor.change(2, 'cancel').expect(500);
    await doctor.change(2, 'reschedule', { from: startsAt + halfHour, startsAt: startsAt + 3 * halfHour }).expect(500);
    assert.deepEqual(read(), before);
    database.exec('DROP TRIGGER fail_write');
  }
  await doctor.change(1, 'approve').expect(204);
});

it('bildirimde ve hareketlerde neden, bölüm veya ücret bulunmaz', async (t) => {
  const { patient, doctor, database } = await setup(t, 'manual');
  database.prepare("UPDATE users SET specialty = 'Gizli bölüm' WHERE id = ?").run(doctor.id);
  await doctor.setFee(98765).expect(204);
  for (const offset of [0, 1]) {
    await patient.book({ startsAt: startsAt + offset * halfHour, expectedFee: 98765, visitReason: 'Gizli şikâyet' }).expect(201);
  }
  await doctor.change(1, 'reject', { reason: 'Gizli ret' }).expect(204);
  await doctor.change(2, 'approve').expect(204);
  await doctor.change(2, 'cancel', { reason: 'Gizli iptal' }).expect(204);
  for (const user of [patient, doctor]) {
    const body = await user.notices();
    assert.ok(body.notifications.length >= 2);
    for (const entry of body.notifications) {
      assert.deepEqual(Object.keys(entry).sort(),
        ['appointmentId', 'createdAt', 'date', 'doctorId', 'id', 'name', 'previousStartsAt', 'read', 'startsAt', 'type']);
    }
    const { events } = (await user.get('/1')).body;
    assert.equal(/Gizli|98765|example\.test/.test(JSON.stringify([body, events])), false);
  }
  const stored = ['appointment_events', 'notifications'].map((table) => database.prepare(`SELECT * FROM ${table}`).all());
  assert.equal(/Gizli|98765/.test(JSON.stringify(stored)), false);
});

it('otomatik yenileme 30 dakikalık süreyi, son etkinliği ve cookie süresini uzatmaz', async (t) => {
  const { app, patient } = await setup(t);
  const entry = () => [...app.locals.sessionStore.open.values()].find((item) => item.userId === patient.id);
  await patient.get().expect(200);
  const start = { ...entry() };
  for (let passed = 1; passed < 30; passed += 1) {
    t.mock.timers.tick(minute);
    const response = await patient.raw(list).expect(200).expect('Cache-Control', 'no-store');
    assert.equal(response.headers['set-cookie'], undefined);
  }
  assert.deepEqual(entry(), start);
  t.mock.timers.tick(minute);
  await patient.raw(list).expect(401);
  await patient.get().expect(401);
  app.locals.sessionStore.pruneExpired();
  assert.equal(entry(), undefined);
});

it('gerçek kullanım süreyi yeniler, aradaki otomatik yenileme bunu kısaltmaz', async (t) => {
  const { patient } = await setup(t);
  await patient.get().expect(200);
  t.mock.timers.tick(20 * minute);
  await patient.raw(list).expect(200);
  await patient.read('/read-all', { upTo: 1 }).expect(204);
  t.mock.timers.tick(20 * minute);
  await patient.raw(list).expect(200);
  await patient.get().expect(200);
});

it('kapatılan oturumun ve silinen kullanıcının otomatik yenilemesi reddedilir', async (t) => {
  const { app, patient, doctor, database } = await setup(t);
  const { sessionStore } = app.locals;
  sessionStore.closeOthers('', patient.id);
  const { body } = await patient.raw(list).expect(401);
  assert.equal(body.error.code, 'SESSION_CLOSED');
  database.prepare('UPDATE users SET webauthn_user_id = ? WHERE id = ?').run('changed', doctor.id);
  await doctor.raw(list).expect(401);
});
