import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { it } from 'node:test';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { config } from '../src/config/env.js';
import { openDatabase } from '../src/database/connection.js';
import { demoDoctors, seedDemoDoctors } from '../src/database/demoDoctors.js';
import { applyMigrations } from '../src/database/migrate.js';
import { PasskeyRepository } from '../src/database/repositories/passkey.repository.js';
import { UserRepository } from '../src/database/repositories/user.repository.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const origin = config.expectedOrigin;

function memoryDatabase(t) {
  const database = openDatabase({ databasePath: ':memory:' });
  applyMigrations(database);
  t.after(() => database.close());
  return database;
}

function snapshot(database) {
  return ['users', 'passkeys', 'appointments', 'security_events', 'doctor_invites']
    .map((table) => database.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all());
}

it('12 bölümde üçer doktor ekler, tekrar çalışınca hiçbir kayıt değişmez', (t) => {
  const database = memoryDatabase(t);
  assert.deepEqual(seedDemoDoctors(database), { added: 36, updated: 0, skipped: 0 });
  const groups = database.prepare(`
    SELECT specialty, count(*) AS n FROM users WHERE role = 'doctor' GROUP BY specialty
  `).all();
  assert.equal(groups.length, 12);
  assert.ok(groups.every(({ n }) => n === 3));
  assert.equal(database.prepare('SELECT count(DISTINCT display_name) AS n FROM users').get().n, 36);

  const before = snapshot(database);
  assert.deepEqual(seedDemoDoctors(database), { added: 0, updated: 0, skipped: 36 });
  assert.deepEqual(snapshot(database), before);
});

it('mevcut kullanıcı, Passkey ve randevular korunur, çakışan hesap değiştirilmez', (t) => {
  const database = memoryDatabase(t);
  const users = new UserRepository(database);
  const doctor = users.createUser({ username: 'ece', email: 'ece@example.test', displayName: 'Dr. Ece Demo' });
  database.prepare("UPDATE users SET role = 'doctor', specialty = 'Kardiyoloji' WHERE id = ?").run(doctor.id);
  const patient = users.createUser({ username: demoDoctors[0].username, email: 'hasta@example.test' });
  new PasskeyRepository(database).createPasskey({
    userId: patient.id, name: 'Demo', credentialId: 'demo', publicKey: new Uint8Array([1]),
  });
  database.prepare(`
    INSERT INTO appointments (patient_id, doctor_id, starts_at, created_at, updated_at) VALUES (?, ?, 1800000, 0, 0)
  `).run(patient.id, doctor.id);
  const before = snapshot(database);

  assert.deepEqual(seedDemoDoctors(database), { added: 35, updated: 0, skipped: 1 });
  const [allUsers, ...others] = snapshot(database);
  assert.deepEqual(allUsers.slice(0, 2), before[0]);
  assert.deepEqual(others, before.slice(1));
});

it('otomatik onay yalnızca kurgusal doktorlarda açılır, önceden eklenenler de geçer', (t) => {
  const database = memoryDatabase(t);
  const users = new UserRepository(database);
  const doctor = users.createUser({ username: 'ece', email: 'ece@example.test', displayName: 'Dr. Ece Demo' });
  database.prepare("UPDATE users SET role = 'doctor' WHERE id = ?").run(doctor.id);
  seedDemoDoctors(database);
  database.prepare("UPDATE users SET approval_mode = 'manual'").run();
  // Aynı ad ve e-postaya sahip ama Passkey'i olan hesap kurgusal sayılmaz.
  const [owned] = demoDoctors;
  new PasskeyRepository(database).createPasskey({
    userId: users.findUserByUsername(owned.username).id, name: 'Demo', credentialId: 'demo', publicKey: new Uint8Array([1]),
  });

  assert.deepEqual(seedDemoDoctors(database), { added: 0, updated: 35, skipped: 1 });
  assert.deepEqual(database.prepare("SELECT username FROM users WHERE approval_mode = 'manual' ORDER BY id").pluck().all(),
    ['ece', owned.username]);
});

it('ekleme yarıda kesilirse hiçbir doktor kalmaz', (t) => {
  const database = memoryDatabase(t);
  database.exec(`
    CREATE TRIGGER stop_seed BEFORE INSERT ON users WHEN (SELECT count(*) FROM users) = 20
    BEGIN SELECT RAISE(ABORT, 'durduruldu'); END
  `);
  assert.throws(() => seedDemoDoctors(database), /durduruldu/);
  assert.equal(database.prepare('SELECT count(*) AS n FROM users').get().n, 0);
});

it('kurgusal doktorun geçiş anahtarı yoktur, giriş ve aynı adla kayıt reddedilir', async (t) => {
  const database = memoryDatabase(t);
  seedDemoDoctors(database);
  const app = createApp({ database });
  t.after(() => {
    app.locals.challengeService.close();
    app.locals.authenticationChallengeService.close();
  });
  assert.equal(database.prepare('SELECT count(*) AS n FROM passkeys').get().n, 0);

  const doctor = new UserRepository(database).findUserByUsername(demoDoctors[0].username);
  const agent = request.agent(app);
  const { body } = await agent.post('/api/auth/login/options').set('Origin', origin).send({}).expect(200);
  await agent.post('/api/auth/login/verify').set('Origin', origin).set('X-Authentication-CSRF', body.csrfToken)
    .send({ flowId: body.flowId, response: { id: 'uydurma', response: { userHandle: doctor.webAuthnUserId } } })
    .expect(400);
  await agent.get('/api/auth/profile').expect(401);

  const registration = await request(app).post('/api/auth/register/options').set('Origin', origin)
    .send({ username: doctor.username, email: 'yeni@example.test', passkeyName: 'Deneme' });
  assert.equal(registration.status, 409);
  assert.equal(database.prepare('SELECT count(*) AS n FROM passkeys').get().n, 0);
});

it('komut yerelde çalışır, üretimde ve olmayan veritabanında yazmadan durur', (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'passkey-seed-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const databasePath = path.join(directory, 'demo.sqlite');
  const run = (extra = {}) => spawnSync(process.execPath, ['scripts/demo-seed.js'], {
    cwd: root, encoding: 'utf8',
    env: {
      ...process.env, NODE_ENV: 'development', HOST: 'localhost', RP_ID: 'localhost',
      EXPECTED_ORIGIN: 'http://localhost:3000', DATABASE_PATH: databasePath, ...extra,
    },
  });
  const count = () => {
    const database = openDatabase({ databasePath });
    try {
      return database.prepare('SELECT count(*) AS n FROM users').get().n;
    } finally {
      database.close();
    }
  };

  assert.match(run().stderr, /db:migrate/);
  assert.equal(existsSync(databasePath), false);
  const database = openDatabase({ databasePath });
  applyMigrations(database);
  database.close();

  const production = run({ NODE_ENV: 'production', EXPECTED_ORIGIN: 'https://example.test' });
  assert.notEqual(production.status, 0);
  assert.match(production.stderr, /yalnızca yerel geliştirme/);
  assert.equal(count(), 0);

  assert.match(run().stdout, /36 eklendi, 0 otomatik onaya geçti, 0 zaten/);
  assert.match(run().stdout, /0 eklendi, 0 otomatik onaya geçti, 36 zaten/);
  assert.equal(count(), 36);
});
