import assert from 'node:assert/strict';
import { it } from 'node:test';
import request from 'supertest';
import { demoDoctors, seedDemoDoctors } from '../src/database/demoDoctors.js';
import { PasskeyRepository } from '../src/database/repositories/passkey.repository.js';
import { UserRepository } from '../src/database/repositories/user.repository.js';
import { createCalendarFile } from '../src/services/appointmentCalendarFile.js';
import { AppointmentService } from '../src/services/appointment.service.js';
import { base, setup, startsAt } from './helpers/clinic.js';

const halfHour = 30 * 60 * 1000;
const rows = (database) => database.prepare('SELECT * FROM appointments ORDER BY id').all();
const feeOf = (database, { id }) => database.prepare('SELECT consultation_fee FROM users WHERE id = ?').pluck().get(id);

function insertCompleted(database, patient, doctor, fee, time = startsAt - 48 * halfHour) {
  return Number(database.prepare(`
    INSERT INTO appointments (patient_id, doctor_id, starts_at, status, fee, created_at, updated_at)
    VALUES (?, ?, ?, 'completed', ?, 1, 1)
  `).run(patient.id, doctor.id, time, fee).lastInsertRowid);
}

it('doktor kendi ücretini 0 ile 100000 arasında değiştirir ve boşaltır', async (t) => {
  const { patient, doctor, login, database } = await setup(t);
  const other = await login('second', 'doctor');
  await other.setFee(300).expect(204);
  for (const fee of [0, 1, 100000, 750]) {
    await doctor.setFee(fee).expect(204);
    assert.equal(feeOf(database, doctor), fee);
  }
  for (const fee of [-1, 100001, 1.5, '500', '', true, [], {}, Number.MAX_SAFE_INTEGER, undefined]) {
    await doctor.setFee(fee).expect(400);
  }
  assert.deepEqual([feeOf(database, doctor), feeOf(database, other)], [750, 300]);
  assert.equal((await patient.get('/doctors')).body.doctors.find((entry) => entry.id === doctor.id).fee, 750);
  await doctor.setFee(null).expect(204);
  assert.equal(feeOf(database, doctor), null);
});

it('hasta, oturumsuz istek ve eksik CSRF veya yanlış Origin ücret değiştiremez', async (t) => {
  const { app, patient, doctor, database } = await setup(t);
  await doctor.setFee(500).expect(204);
  await patient.setFee(1).expect(403);
  await doctor.setFee(1).unset('X-CSRF-Token').expect(403);
  await doctor.setFee(1).set('Origin', 'https://other.test').expect(403);
  await request(app).patch(base + '/fee').send({ fee: 1 }).expect(401);
  assert.deepEqual([feeOf(database, doctor), feeOf(database, patient)], [500, null]);
});

it('randevu ücreti veritabanından okunur, istemcinin sahte ücreti kaydedilmez', async (t) => {
  const { patient, doctor, database } = await setup(t);
  await doctor.setFee(1500).expect(204);
  for (const expectedFee of [1, 0, null, '1500', 1499]) {
    const { body } = await patient.book({ expectedFee, fee: expectedFee }).expect(409);
    assert.equal(body.code, 'FEE_CHANGED');
    assert.match(body.message, /Yeni ücret: 1\.500 TL/);
  }
  await patient.book({ expectedFee: undefined }).expect(400);
  assert.equal(rows(database).length, 0);
  await patient.book({ expectedFee: 1500, fee: 1, paidAt: 5, paid_at: 5 }).expect(201);
  assert.deepEqual([rows(database)[0].fee, rows(database)[0].paid_at], [1500, null]);
});

it('ücret sonradan değişince eski randevu aynı kalır, yeni talep yeni ücreti alır', async (t) => {
  const { patient, doctor, database } = await setup(t, 'manual');
  await patient.book().expect(201);
  await doctor.setFee(500).expect(204);
  assert.match((await patient.book({ startsAt: startsAt + halfHour }).expect(409)).body.message, /Yeni ücret: 500 TL/);
  await patient.book({ startsAt: startsAt + halfHour, expectedFee: 500 }).expect(201);
  await doctor.setFee(900).expect(204);
  await doctor.change(2, 'approve').expect(204);
  await doctor.change(2, 'reschedule', { from: startsAt + halfHour, startsAt: startsAt + 3 * halfHour }).expect(204);
  await patient.book({ startsAt: startsAt + 2 * halfHour, expectedFee: 900 }).expect(201);
  await doctor.setFee(null).expect(204);
  assert.deepEqual(rows(database).map((row) => row.fee), [null, 500, 900]);
  assert.deepEqual((await patient.get('/2').expect(200)).body.fee, 500);
});

it('eş zamanlı ücret değişikliği ve talep, hastanın görmediği ücreti kaydetmez', async (t) => {
  const { patient, doctor, database } = await setup(t);
  await doctor.setFee(500).expect(204);
  const [booked] = await Promise.all([patient.book({ expectedFee: 500 }), doctor.setFee(800)]);
  assert.ok([201, 409].includes(booked.status));
  assert.deepEqual(rows(database).map((row) => row.fee), booked.status === 201 ? [500] : []);
});

it('ödemeyi yalnızca randevunun doktoru işaretler ve geri alır', async (t) => {
  const { patient, doctor, login, database } = await setup(t);
  const other = await login('second', 'doctor');
  const id = insertCompleted(database, patient, doctor, 700);
  for (const action of ['pay', 'unpay']) {
    await other.change(id, action).expect(404);
    await patient.change(id, action).expect(403);
    await doctor.change(id, action).unset('X-CSRF-Token').expect(403);
    await doctor.change(id, action).set('Origin', 'https://other.test').expect(403);
  }
  assert.equal(rows(database)[0].paid_at, null);
  await doctor.change(id, 'unpay').expect(409);
  await doctor.change(id, 'pay').expect(204);
  await doctor.change(id, 'pay').expect(409);
  assert.equal(rows(database)[0].paid_at, startsAt - 60000);
  assert.equal((await patient.get('/' + id)).body.paidAt, startsAt - 60000);
  await other.change(id, 'unpay').expect(404);
  await doctor.change(id, 'unpay').expect(204);
  assert.deepEqual([rows(database)[0].paid_at, rows(database)[0].status, rows(database)[0].fee], [null, 'completed', 700]);
});

it('tamamlanmamış, ücretsiz veya ücreti belirtilmemiş randevu ödenemez', async (t) => {
  const { patient, doctor, database } = await setup(t);
  for (const fee of [null, 0]) insertCompleted(database, patient, doctor, fee, startsAt - (fee === null ? 96 : 48) * halfHour);
  const insert = database.prepare(`INSERT INTO appointments (patient_id, doctor_id, starts_at, status, fee, created_at, updated_at)
    VALUES (?, ?, ?, ?, 500, 1, 1)`);
  for (const [index, status] of ['pending', 'scheduled', 'cancelled', 'rejected'].entries()) {
    insert.run(patient.id, doctor.id, startsAt + index * halfHour, status);
  }
  for (const { id } of rows(database)) await doctor.change(id, 'pay').expect(409);
  assert.ok(rows(database).every((row) => row.paid_at === null));
  for (const { id } of rows(database)) {
    assert.throws(() => database.prepare('UPDATE appointments SET paid_at = 1 WHERE id = ?').run(id), /CHECK/);
  }
});

it('randevu detayını yalnızca hastası ve doktoru görür', async (t) => {
  const { app, patient, doctor, login } = await setup(t);
  const otherDoctor = await login('second', 'doctor');
  const otherPatient = await login('other', 'patient');
  await doctor.setFee(500).expect(204);
  await patient.book({ expectedFee: 500, visitReason: 'Gizli neden' }).expect(201);
  const expected = {
    now: startsAt - 60000, id: 1, startsAt, status: 'scheduled', previousStartsAt: null, closedBy: null, reason: null,
    visitReason: 'Gizli neden', visitType: 'control', needsApproval: 0, fee: 500, paidAt: null, specialty: 'Göz', doctor: 'doctor', patient: 'patient',
    historySince: null,
    events: [['REQUESTED', 'patient'], ['APPROVED', 'system']].map(([type, actor]) => ({
      type, actor, startsAt, previousStartsAt: null, createdAt: startsAt - 60000,
    })),
  };
  for (const owner of [patient, doctor]) assert.deepEqual((await owner.get('/1').expect(200)).body, expected);
  for (const stranger of [otherDoctor, otherPatient]) {
    for (const path of ['/1', '/1/calendar.ics', '/99', '/99/calendar.ics']) {
      const response = await stranger.get(path).expect(404);
      assert.deepEqual(response.body, { message: 'Randevu bulunamadı.' });
    }
  }
  for (const path of ['/1', '/1/calendar.ics']) await request(app).get(base + path).expect(401);
  for (const path of ['/0', '/abc', '/1 OR 1=1', '/abc/calendar.ics']) await patient.get(path).expect(400);
});

it('.ics dosyası yalnızca planlanmış randevuda verilir ve kişisel ayrıntı içermez', async (t) => {
  const { patient, doctor, database } = await setup(t, 'manual');
  database.prepare("UPDATE users SET display_name = 'Dr. Ece; Demo', specialty = 'Göz, Retina' WHERE id = ?").run(doctor.id);
  await doctor.setFee(12345).expect(204);
  await patient.book({ expectedFee: 12345, visitReason: 'Gizli neden' }).expect(201);
  await patient.get('/1/calendar.ics').expect(409);
  await doctor.change(1, 'approve').expect(204);
  for (const owner of [patient, doctor]) {
    const response = await owner.get('/1/calendar.ics').expect(200).expect('Content-Type', /^text\/calendar; charset=utf-8/)
      .expect('Content-Disposition', 'attachment; filename="randevu.ics"').expect('Cache-Control', 'no-store');
    const lines = response.text.replaceAll('\r\n ', '').split('\r\n');
    assert.deepEqual(lines.map((line) => line.split(':')[0]), ['BEGIN', 'VERSION', 'PRODID', 'BEGIN', 'UID', 'DTSTAMP',
      'DTSTART', 'DTEND', 'SUMMARY', 'LOCATION', 'END', 'END', '']);
    assert.ok(lines.includes('DTSTART:20300610T060000Z') && lines.includes('DTEND:20300610T063000Z'));
    assert.ok(lines.includes('SUMMARY:Passkey Health randevusu: Dr. Ece\\; Demo\\, Göz\\, Retina'));
    for (const secret of ['Gizli', 'patient', '12345', 'example.test']) assert.equal(response.text.includes(secret), false);
  }
  await patient.change(1, 'cancel').expect(204);
  await patient.get('/1/calendar.ics').expect(409);
  const past = new AppointmentService(database);
  database.prepare("UPDATE appointments SET status = 'scheduled', closed_by = NULL").run();
  t.mock.timers.setTime(startsAt);
  assert.throws(() => past.calendarFile(patient.id, 1), { status: 409 });
});

it('.ics metni satır enjeksiyonunu engeller ve uzun satırları harf bölmeden katlar', () => {
  const doctor = 'Dr. ' + 'Şğıöçü'.repeat(20) + '\\ a;b,c\r\nATTENDEE:x\nBEGIN:VALARM\u0007';
  const file = createCalendarFile({ id: 5, doctor, specialty: 'Göz', startsAt }, startsAt);
  assert.ok(file.endsWith('END:VCALENDAR\r\n'));
  assert.equal(/[^\r]\n|\r[^\n]/.test(file), false);
  const lines = file.split('\r\n');
  assert.ok(lines.every((line) => Buffer.byteLength(line) <= 75 && !line.includes('\ufffd')));
  assert.equal(lines.some((line) => /^(ATTENDEE|BEGIN:VALARM)/.test(line)), false);
  const summary = file.replaceAll('\r\n ', '').split('\r\n').find((line) => line.startsWith('SUMMARY:'));
  assert.equal(summary, 'SUMMARY:Passkey Health randevusu: Dr. ' + 'Şğıöçü'.repeat(20)
    + '\\\\ a\\;b\\,c\\nATTENDEE:x\\nBEGIN:VALARM\\, Göz');
});

it('seed yalnızca kendi kurgusal doktorlarına ücret yazar ve yazılmış ücreti korur', async (t) => {
  const { patient, doctor, database } = await setup(t);
  seedDemoDoctors(database);
  assert.ok(demoDoctors.every(({ fee }) => Number.isInteger(fee) && fee > 0 && fee <= 100000));
  const read = () => database.prepare("SELECT username, consultation_fee AS fee FROM users WHERE username LIKE 'demo.%' ORDER BY id").all();
  const expected = demoDoctors.map(({ username, fee }) => ({ username, fee }));
  assert.deepEqual(read(), expected);
  assert.deepEqual([feeOf(database, doctor), feeOf(database, patient)], [null, null]);

  // 010 öncesinde eklenmiş kurgusal doktorlar, sahibi olan bir hesap ve önceden yazılmış bir ücret.
  database.prepare("UPDATE users SET consultation_fee = NULL WHERE username LIKE 'demo.%'").run();
  const users = new UserRepository(database);
  const [owned, priced] = demoDoctors;
  new PasskeyRepository(database).createPasskey({
    userId: users.findUserByUsername(owned.username).id, name: 'Demo', credentialId: 'owned', publicKey: new Uint8Array([1]),
  });
  database.prepare('UPDATE users SET consultation_fee = 5 WHERE username = ?').run(priced.username);
  await doctor.setFee(250).expect(204);
  assert.deepEqual(seedDemoDoctors(database), { added: 0, updated: 34, skipped: 2 });
  assert.deepEqual(read(), [{ ...expected[0], fee: null }, { ...expected[1], fee: 5 }, ...expected.slice(2)]);
  assert.equal(feeOf(database, doctor), 250);
  assert.deepEqual(seedDemoDoctors(database), { added: 0, updated: 0, skipped: 36 });
});
