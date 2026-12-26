import assert from 'node:assert/strict';
import { it } from 'node:test';
import request from 'supertest';
import { setup } from './helpers/clinic.js';

const valid = { displayName: 'Ada Örnek', email: 'ada@example.test', avatarColor: 'violet' };
const users = (database) => database.prepare('SELECT * FROM users ORDER BY id').all();
const events = (database, id) => database.prepare('SELECT * FROM security_events WHERE user_id = ? ORDER BY id DESC').all(id);
const user = async (person) => (await person.raw('/api/auth/profile').expect(200)).body.user;

it('iki rol de adını, e-postasını ve avatar rengini düzenler', async (t) => {
  const { patient, doctor } = await setup(t);
  const { body } = await patient.saveProfile({ displayName: '  Ada Örnek ', email: ' ADA@Example.Test ', avatarColor: 'violet' }).expect(200);
  assert.deepEqual(body, valid);
  assert.deepEqual(await user(patient), { username: 'patient', role: 'patient', ...valid });
  await doctor.saveProfile({ displayName: 'Dr. Can Örnek', email: 'can@example.test', avatarColor: 'rose' }).expect(200);
  const saved = await user(doctor);
  assert.equal(saved.displayName, 'Dr. Can Örnek');
  assert.equal(saved.specialty, 'Göz');
  assert.equal((await patient.get('/doctors').expect(200)).body.doctors[0].name, 'Dr. Can Örnek');
  assert.equal((await patient.raw('/api/patient/overview').expect(200)).body.name, 'Ada Örnek');
});

it('kayıttaki ad ve e-posta kurallarını sunucuda uygular', async (t) => {
  const { patient, doctor, database } = await setup(t);
  const before = users(database);
  for (const change of [
    { email: '' }, { email: 'ada' }, { email: 'ada@example' }, { email: 'a b@example.test' }, { email: null }, { email: 5 },
    { email: 'a'.repeat(250) + '@example.test' }, { displayName: 'a'.repeat(81) }, { displayName: 'a\nb' }, { displayName: null },
    { displayName: ['a'] }, { avatarColor: 'siyah' }, { avatarColor: null }, { avatarColor: 'url(https://evil.example)' },
  ]) {
    const { body } = await patient.saveProfile({ ...valid, ...change }).expect(400);
    assert.ok(body.message, JSON.stringify(change));
  }
  for (const data of [{}, [], { displayName: 'Ada' }]) await patient.saveProfile(data).expect(400);
  await doctor.saveProfile({ ...valid, displayName: '  ' }).expect(400);
  assert.deepEqual(users(database), before);
  await patient.saveProfile({ ...valid, displayName: '' }).expect(200);
  assert.equal((await user(patient)).displayName, null);
});

it('başka hesabın e-postası anlaşılır mesajla reddedilir', async (t) => {
  const { patient, database } = await setup(t);
  const before = users(database);
  for (const email of ['doctor@example.test', ' DOCTOR@example.test ']) {
    const { body } = await patient.saveProfile({ ...valid, email }).expect(409);
    assert.match(body.message, /başka bir hesapta kullanılıyor/);
  }
  assert.deepEqual(users(database), before);
  await patient.saveProfile({ ...valid, email: 'patient@example.test' }).expect(200);
});

it('rol, kullanıcı adı, uzmanlık veya kullanıcı numarası gönderilirse hiçbir şey değişmez', async (t) => {
  const { patient, doctor, database } = await setup(t);
  const before = users(database);
  for (const extra of [
    { role: 'doctor' }, { username: 'yonetici' }, { specialty: 'Kardiyoloji' }, { id: doctor.id }, { userId: doctor.id },
    { user_id: doctor.id }, { webAuthnUserId: 'x' }, { fee: 0 }, { approval_mode: 'auto' },
  ]) {
    for (const person of [patient, doctor]) {
      const { body } = await person.saveProfile({ ...valid, ...extra }).expect(400);
      assert.match(body.message, /Yalnızca görünen ad/, JSON.stringify(extra));
    }
  }
  assert.deepEqual(users(database), before);
  await patient.raw('/api/doctor/summary').expect(403);
});

it('yalnızca oturum sahibinin kaydı değişir', async (t) => {
  const { app, patient, doctor, database, login } = await setup(t);
  const other = await login('baska', 'patient');
  const read = (id) => database.prepare('SELECT * FROM users WHERE id = ?').get(id);
  const before = [read(doctor.id), read(other.id)];
  await patient.saveProfile(valid).expect(200);
  assert.deepEqual([read(doctor.id), read(other.id)], before);
  await request(app).patch('/api/auth/profile/' + other.id).send(valid).expect(404);
  await request(app).patch('/api/auth/profile').send(valid).expect(401);
});

it('CSRF, Origin ve JSON denetimi olmadan profil değişmez', async (t) => {
  const { patient, doctor, database } = await setup(t);
  const before = users(database);
  await patient.saveProfile(valid, { 'X-CSRF-Token': '' }).expect(403);
  await patient.saveProfile(valid, { 'X-CSRF-Token': 'yanlis' }).expect(403);
  await patient.saveProfile(valid, { Origin: 'https://evil.example' }).expect(403);
  const foreign = (await doctor.raw('/api/auth/profile').expect(200)).body.csrfToken;
  await patient.saveProfile(valid, { 'X-CSRF-Token': foreign }).expect(403);
  await patient.saveProfile('displayName=x', { 'Content-Type': 'application/x-www-form-urlencoded' }).expect(415);
  assert.deepEqual(users(database), before);
});

it('değişiklik hesap hareketlerine değerler olmadan bir kez yazılır', async (t) => {
  const { patient, database } = await setup(t);
  const logs = [];
  for (const method of ['log', 'warn', 'error']) t.mock.method(console, method, (...args) => logs.push(args));
  const count = events(database, patient.id).length;
  await patient.saveProfile(valid).expect(200);
  await patient.saveProfile(valid).expect(200);
  await patient.saveProfile({ ...valid, email: 'bozuk' }).expect(400);
  const rows = events(database, patient.id);
  assert.equal(rows.length, count + 1);
  assert.equal(rows[0].event_type, 'PROFILE_UPDATED');
  assert.doesNotMatch(JSON.stringify(rows), /Ada|example\.test/);
  assert.deepEqual(logs, []);
  const history = await patient.raw('/api/auth/security-events').expect(200);
  assert.equal(history.body.events[0].eventType, 'PROFILE_UPDATED');
});

it('olay yazılamazsa profil de değişmez', async (t) => {
  const { patient, database } = await setup(t);
  t.mock.method(console, 'error', () => {});
  database.exec("CREATE TRIGGER fail_profile BEFORE INSERT ON security_events WHEN NEW.event_type = 'PROFILE_UPDATED' BEGIN SELECT RAISE(ABORT, 'gizli'); END");
  const before = users(database);
  const response = await patient.saveProfile(valid).expect(500);
  assert.doesNotMatch(response.text, /gizli|Ada/);
  assert.deepEqual(users(database), before);
});

it('art arda denemeler sınırlanır', async (t) => {
  const { patient } = await setup(t);
  for (let count = 0; count < 30; count += 1) await patient.saveProfile({ ...valid, email: 'doctor@example.test' }).expect(409);
  const { body } = await patient.saveProfile(valid).expect(429);
  assert.equal(body.error.code, 'PUBLIC_RATE_LIMITED');
});
