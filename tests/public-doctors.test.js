import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/database/connection.js';
import { applyMigrations } from '../src/database/migrate.js';
import { setup, startsAt } from './helpers/clinic.js';

const halfHour = 30 * 60 * 1000;
const fields = ['experienceYears', 'fee', 'id', 'name', 'nextSlot', 'specialty'];

function emptyApp(t, options) {
  const database = openDatabase({ databasePath: ':memory:' });
  applyMigrations(database);
  const app = createApp({ database, ...options });
  t.after(() => {
    app.locals.challengeService.close();
    app.locals.authenticationChallengeService.close();
    database.close();
  });
  return { app, database };
}

function addDoctor(database, number, displayName, specialty) {
  return Number(database.prepare(`
    INSERT INTO users (webauthn_user_id, username, email, display_name, role, specialty, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'doctor', ?, 1, 1)
  `).run('w' + number, 'gizli.kullanici.' + number, `gizli${number}@example.test`, displayName, specialty).lastInsertRowid);
}

describe('Girişsiz doktor listesi', () => {
  it('yalnızca izin verilen alanları döndürür, çerez yazmaz', async (t) => {
    const { app, doctor, patient, database } = await setup(t, 'manual');
    database.prepare(`UPDATE users SET display_name = 'Dr. Ada Örnek', consultation_fee = 750, experience_years = 12,
      bio = 'gizli tanıtım' WHERE id = ?`).run(doctor.id);
    await patient.book({ visitReason: 'gizli neden', expectedFee: 750 }).expect(201);
    const response = await request(app).get('/api/doctors').expect(200);
    assert.deepEqual(Object.keys(response.body), ['doctors']);
    assert.deepEqual(response.body.doctors, [{
      id: doctor.id, name: 'Dr. Ada Örnek', specialty: 'Göz', experienceYears: 12, fee: 750, nextSlot: startsAt + halfHour,
    }]);
    assert.equal(response.headers['set-cookie'], undefined);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.doesNotMatch(response.text, /gizli|example\.test|patient|manual|approval|rating|bio|favorite|username/i);
  });

  it('görünen adı olmayan doktorun kullanıcı adını yazmaz', async (t) => {
    const { app, database } = emptyApp(t);
    addDoctor(database, 1, null, null);
    const { body, text } = await request(app).get('/api/doctors').expect(200);
    assert.deepEqual(Object.keys(body.doctors[0]).sort(), fields);
    assert.equal(body.doctors[0].name, 'Doktor');
    assert.equal(body.doctors[0].specialty, 'Genel Tıp');
    assert.doesNotMatch(text, /gizli/);
  });

  it('hasta hesaplarını listelemez, yazma isteği kabul etmez', async (t) => {
    const { app, patient } = await setup(t);
    const { body } = await request(app).get('/api/doctors').expect(200);
    assert.ok(body.doctors.every((entry) => entry.id !== patient.id));
    for (const method of ['post', 'put', 'patch', 'delete']) await request(app)[method]('/api/doctors').expect(404);
  });

  it('doktor ve bölüm sayısı sorgu sayısını artırmaz', async (t) => {
    const count = async (doctors) => {
      const { app, database } = emptyApp(t);
      for (let number = 1; number <= doctors; number += 1) addDoctor(database, number, 'Dr. ' + number, 'Bölüm ' + number);
      const statement = Object.getPrototypeOf(database.prepare('SELECT 1'));
      let calls = 0;
      const originals = ['all', 'get'].map((name) => [name, statement[name]]);
      for (const [name, original] of originals) {
        statement[name] = function counted(...args) {
          calls += 1;
          return original.apply(this, args);
        };
      }
      try {
        const { body } = await request(app).get('/api/doctors').expect(200);
        assert.equal(body.doctors.length, doctors);
      } finally {
        for (const [name, original] of originals) statement[name] = original;
      }
      return calls;
    };
    const few = await count(1);
    assert.ok(few > 0);
    assert.equal(await count(12), few);
  });

  it('hız sınırını aşan isteği 429 ile reddeder', async (t) => {
    const { app } = emptyApp(t, { publicRateLimitOptions: { limit: 2 } });
    await request(app).get('/api/doctors').expect(200);
    await request(app).get('/api/doctors').expect(200);
    const { body } = await request(app).get('/api/doctors').expect(429);
    assert.equal(body.error.code, 'PUBLIC_RATE_LIMITED');
    await request(app).get('/api/health').expect(200);
  });

  it('hız sınırı ayar verilmeden de açıktır', async (t) => {
    const { app } = emptyApp(t);
    const { headers } = await request(app).get('/api/doctors').expect(200);
    assert.match(headers['ratelimit-policy'], /q=60; w=60/);
  });
});

describe('Seçimin girişten sonraya taşınması', () => {
  const context = vm.createContext({ URLSearchParams });
  vm.runInContext(readFileSync(new URL('../public/js/choice.js', import.meta.url), 'utf8'), context);
  const { accountPath, readChoice, choiceQuery } = context;

  it('geçerli bölüm, doktor ve gün korunur', () => {
    const query = choiceQuery({ department: 'Göz Hastalıkları', doctorId: 12, date: '2026-12-28' });
    assert.deepEqual({ ...readChoice(query) }, { department: 'Göz Hastalıkları', doctorId: 12, date: '2026-12-28' });
    assert.equal(accountPath(query), '/account.html' + query + '#randevu-al');
    assert.equal(accountPath('?durum=kapatildi&doktor=5'), '/account.html?doktor=5#randevu-al');
  });

  it('seçim yoksa doğrudan hesap sayfası açılır', () => {
    for (const search of ['', '?', '?durum=sona-erdi']) assert.equal(accountPath(search), '/account.html');
  });

  it('dış adrese yönlendirme yapılamaz', () => {
    const targets = ['https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)', 'https:evil.example', '/account.html@evil.example'];
    for (const target of targets) {
      for (const name of ['devam', 'next', 'redirect', 'returnTo', 'bolum', 'doktor', 'tarih']) {
        const path = accountPath('?' + new URLSearchParams({ [name]: target }));
        const url = new URL(path, 'http://localhost:3000');
        assert.equal(url.origin, 'http://localhost:3000', name + ' ' + target);
        assert.equal(url.pathname, '/account.html');
        if (name !== 'bolum') assert.equal(path, '/account.html');
      }
    }
  });

  it('geçersiz değerleri atar', () => {
    for (const search of ['?doktor=0', '?doktor=-1', '?doktor=1e3', '?doktor=1%27--', '?doktor=99999999999999999999',
      '?tarih=2026-02-30', '?tarih=2026-13-01', '?tarih=28.12.2026', '?tarih=2026-12-28T00:00', '?bolum=%20',
      '?bolum=' + 'a'.repeat(81), '?bolum=a%00b', '?bolum=a%0Ab']) {
      assert.deepEqual({ ...readChoice(search) }, {}, search);
      assert.equal(accountPath(search), '/account.html');
    }
  });

  it('giriş, kayıt ve hesap sayfaları seçimi doğrulayan dosyayı kullanır', () => {
    const read = (path) => readFileSync(new URL('../public/' + path, import.meta.url), 'utf8');
    for (const page of ['index.html', 'login.html', 'register.html', 'account.html']) assert.ok(read(page).includes('/js/choice.js'), page);
    assert.match(read('js/login.js'), /const nextPath = accountPath\(location\.search\);/);
    assert.match(read('js/login.js'), /window\.location\.replace\(nextPath\);/);
  });
});
