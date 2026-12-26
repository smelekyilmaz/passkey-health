import assert from 'node:assert/strict';
import { it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { config } from '../src/config/env.js';
import { openDatabase } from '../src/database/connection.js';
import { applyMigrations } from '../src/database/migrate.js';
import { PasskeyRepository } from '../src/database/repositories/passkey.repository.js';
import { SecurityEventRepository } from '../src/database/repositories/securityEvent.repository.js';
import { UserRepository } from '../src/database/repositories/user.repository.js';
import { AuthenticationService } from '../src/services/authentication.service.js';
import { ChallengeService } from '../src/services/challenge.service.js';
import { describeClient } from '../src/services/sessionStore.js';

const origin = config.expectedOrigin;
const chromeMac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const publicKey = new Uint8Array([1]);
const minute = 60 * 1000;

// Yalnızca imza doğrulayıcısı taklit edilir. Oturumlar, cookie'ler ve HTTP istekleri gerçektir.
async function setup(t) {
  const database = openDatabase({ databasePath: ':memory:' });
  applyMigrations(database);
  const users = new UserRepository(database);
  const keys = new PasskeyRepository(database);
  const events = new SecurityEventRepository(database);
  const challengeService = new ChallengeService();
  const hooks = { management: null };
  const authenticationInfo = { userVerified: true, newCounter: 0 };
  const authenticationService = new AuthenticationService({
    database, userRepository: users, passkeyRepository: keys, securityEventRepository: events, challengeService,
    webauthn: { verifyAuthentication: async () => ({ verified: true, authenticationInfo }) },
  });
  const app = createApp({
    database, authenticationService, authenticationChallengeService: challengeService,
    managementWebauthn: {
      verifyAuthentication: async () => {
        await hooks.management?.();
        return { verified: true, authenticationInfo };
      },
      verifyRegistration: async ({ response }) => {
        await hooks.management?.();
        return { verified: true, registrationInfo: { userVerified: true, credential: { id: response.id, publicKey, counter: 0 } } };
      },
    },
  });
  t.after(() => {
    challengeService.close();
    app.locals.challengeService.close();
    app.locals.sessionStore.stop();
    database.close();
  });
  const addUser = (username, ...credentialIds) => {
    const user = users.createUser({ username, email: username + '@example.test' });
    user.keys = credentialIds.map((credentialId) => keys.createPasskey({
      userId: user.id, name: credentialId, credentialId, publicKey,
    }));
    return user;
  };
  async function login(user, credentialId, userAgent = chromeMac) {
    const agent = request.agent(app).set('User-Agent', userAgent);
    const { body } = await agent.post('/api/auth/login/options').set('Origin', origin).send({}).expect(200);
    const response = await agent.post('/api/auth/login/verify').set('Origin', origin)
      .set('X-Authentication-CSRF', body.csrfToken)
      .send({ flowId: body.flowId, response: { id: credentialId, response: { userHandle: user.webAuthnUserId } } });
    if (response.status !== 200) return { status: response.status, agent };
    const cookie = response.headers['set-cookie'][0].split(';')[0];
    const profile = await agent.get('/api/auth/profile').expect(200);
    const send = (method, path, data = {}) => agent[method](path).set('Origin', origin)
      .set('X-CSRF-Token', profile.body.csrfToken).send(data);
    const status = async () => (await agent.get('/api/auth/profile')).status;
    const list = async () => (await agent.get('/api/auth/sessions').expect(200)).body.sessions;
    async function approve(target) {
      const { body: start } = await send('post', '/api/passkeys/reauth/options', target).expect(200);
      return send('post', '/api/passkeys/reauth/verify', {
        token: start.token, response: { id: credentialId, response: { userHandle: user.webAuthnUserId } },
      });
    }
    const removeKey = async (key) => {
      const { body: grant } = await approve({ action: 'remove', id: key.id });
      return send('delete', '/api/passkeys/' + key.id, grant);
    };
    const sessionId = decodeURIComponent(cookie.split('=')[1]).slice(2).split('.')[0];
    return { agent, cookie, sessionId, send, status, list, approve, removeKey };
  }
  const history = (user) => events.findSecurityEventsByUserId(user.id).map((event) => event.eventType);
  return { app, database, keys, hooks, addUser, login, history, authenticationService };
}

it('Passkey kaldırılınca onunla açılmış diğer oturumlar 401 alır, diğerleri açık kalır', async (t) => {
  const { app, addUser, login, history } = await setup(t);
  const user = addUser('one', 'laptop', 'phone');
  const current = await login(user, 'laptop');
  const stolen = await login(user, 'phone');
  const stolenAgain = await login(user, 'phone');
  const sameKey = await login(user, 'laptop');
  assert.equal((await current.removeKey(user.keys[1])).status, 204);

  for (const { cookie } of [stolen, stolenAgain]) {
    for (const path of ['/api/auth/profile', '/api/passkeys', '/api/appointments', '/api/auth/sessions']) {
      const { body } = await request(app).get(path).set('Cookie', cookie).expect(401);
      assert.deepEqual(body.error, { code: 'SESSION_CLOSED', message: 'Oturumunuz kapatıldı, yeniden giriş yapın.' });
    }
  }
  assert.deepEqual([await current.status(), await sameKey.status()], [200, 200]);
  assert.deepEqual(history(user).slice(0, 2), ['PASSKEY_SESSIONS_CLOSED', 'PASSKEY_REMOVED']);
});

it('kendi anahtarını kaldıran oturum açık kalır ve onayı veren anahtara bağlanır', async (t) => {
  const { app, addUser, login } = await setup(t);
  const user = addUser('one', 'a', 'b');
  const current = await login(user, 'a');
  const other = await login(user, 'b');
  const start = (await current.send('post', '/api/passkeys/reauth/options', { action: 'remove', id: user.keys[0].id })).body;
  const grant = (await current.send('post', '/api/passkeys/reauth/verify', {
    token: start.token, response: { id: 'b', response: { userHandle: user.webAuthnUserId } },
  })).body;
  await current.send('delete', '/api/passkeys/' + user.keys[0].id, grant).expect(204);
  assert.deepEqual([await current.status(), await other.status()], [200, 200]);
  assert.equal(app.locals.sessionStore.open.get(current.sessionId).credentialId, 'b');
});

it('başka oturum yoksa Passkey kaldırma yalnızca kaldırma olayını yazar', async (t) => {
  const { addUser, login, history } = await setup(t);
  const user = addUser('one', 'a', 'b');
  const current = await login(user, 'a');
  assert.equal((await current.removeKey(user.keys[0])).status, 204);
  assert.equal(await current.status(), 200);
  assert.equal(history(user).includes('PASSKEY_SESSIONS_CLOSED'), false);
});

it('başarısız Passkey kaldırma hiçbir oturumu kapatmaz', async (t) => {
  const { database, addUser, login } = await setup(t);
  const user = addUser('one', 'a', 'b');
  const current = await login(user, 'a');
  const other = await login(user, 'b');
  await current.send('delete', '/api/passkeys/' + user.keys[1].id, { token: 'x' }).expect(403);
  database.exec(`CREATE TRIGGER fail_event BEFORE INSERT ON security_events
    WHEN NEW.event_type = 'PASSKEY_SESSIONS_CLOSED' BEGIN SELECT RAISE(ABORT, 'x'); END`);
  assert.equal((await current.removeKey(user.keys[1])).status, 500);
  assert.deepEqual([await current.status(), await other.status()], [200, 200]);
});

it('liste yalnızca kendi oturumlarını ve güvenli alanları döndürür', async (t) => {
  const { app, addUser, login } = await setup(t);
  const user = addUser('one', 'a');
  const stranger = addUser('two', 'x');
  const current = await login(user, 'a');
  const phone = await login(user, 'a', 'Mozilla/5.0 (Linux; Android 15; GizliModel) Chrome/143.0 Mobile Safari/537.36');
  const foreign = await login(stranger, 'x');
  const response = await current.agent.get('/api/auth/sessions').expect('Cache-Control', 'no-store').expect(200);
  const { sessions } = response.body;
  assert.deepEqual(sessions.map(({ browser, os, current: own }) => [browser, os, own]),
    [['Chrome', 'macOS', true], ['Chrome', 'Android', false]]);
  assert.deepEqual(Object.keys(sessions[0]).sort(), ['browser', 'current', 'id', 'lastActiveAt', 'os', 'startedAt']);
  for (const secret of [current.sessionId, phone.sessionId, foreign.sessionId, 'GizliModel', 'Mozilla', '127.0.0.1', '::']) {
    assert.ok(secret.length > 1 && !response.text.includes(secret));
  }
  assert.ok(app.locals.sessionStore.open.has(phone.sessionId));
  assert.ok(sessions.every(({ id }) => /^[\w-]{43}$/.test(id)));
  assert.equal(JSON.stringify([...app.locals.sessionStore.open]).includes('GizliModel'), false);
  await request(app).get('/api/auth/sessions').expect(401);
});

it('güvenlik özeti yalnızca oturum sahibinin sayılarını ve son girişini döndürür', async (t) => {
  const { app, addUser, login, database } = await setup(t);
  const user = addUser('one', 'first');
  const other = addUser('two', 'foreign', 'foreign-2', 'foreign-3');
  const mine = await login(user, 'first');
  for (const key of ['foreign', 'foreign-2']) await login(other, key);
  const security = async (session) => (await session.agent.get('/api/auth/security?userId=2').expect(200)).body;
  const lastLogin = (id) => database.prepare('SELECT last_login_at FROM users WHERE id = ?').pluck().get(id);
  assert.deepEqual(await security(mine), { lastLoginAt: lastLogin(user.id), passkeys: 1, otherSessions: 0 });
  assert.notEqual(lastLogin(user.id), null);

  const second = await login(user, 'first');
  assert.equal((await security(mine)).otherSessions, 1);
  assert.equal((await security(second)).otherSessions, 1);
  await mine.send('delete', '/api/auth/sessions').expect(200);
  assert.equal((await security(mine)).otherSessions, 0);
  await request(app).get('/api/auth/security').expect(401);
});

it('her yeni oturum ve yeni Passkey yalnızca hesap sahibine bir bildirim yazar', async (t) => {
  const { addUser, login, database } = await setup(t);
  const user = addUser('one', 'first');
  const other = addUser('two', 'foreign');
  const mine = await login(user, 'first');
  await login(other, 'foreign');
  const types = async () => (await mine.agent.get('/api/notifications').expect(200)).body.notifications.map((item) => item.type);
  assert.deepEqual(await types(), ['SESSION_OPENED']);
  assert.equal((await login(user, 'olmayan')).status, 400);
  assert.deepEqual(await types(), ['SESSION_OPENED']);

  const grant = (await mine.approve({ action: 'add', name: 'Yedek' })).body;
  const { body } = await mine.send('post', '/api/passkeys/register/options', grant).expect(200);
  await mine.send('post', '/api/passkeys/register/verify', { token: body.token, response: { id: 'second' } });
  assert.equal(database.prepare('SELECT count(*) FROM passkeys WHERE user_id = ?').pluck().get(user.id), 2);
  assert.deepEqual(await types(), ['PASSKEY_ADDED', 'SESSION_OPENED']);
  const { notifications: [added] } = (await mine.agent.get('/api/notifications')).body;
  assert.deepEqual([added.name, added.appointmentId, added.startsAt], [null, null, null]);
  assert.equal(database.prepare('SELECT count(*) FROM notifications WHERE user_id = ?').pluck().get(other.id), 1);
});

it('tek oturum kapatılır, başkasınınki ve mevcut oturum kapatılamaz', async (t) => {
  const { addUser, login, history } = await setup(t);
  const user = addUser('one', 'a');
  const stranger = addUser('two', 'x');
  const current = await login(user, 'a');
  const second = await login(user, 'a');
  const third = await login(user, 'a');
  const foreign = await login(stranger, 'x');
  const close = (id) => current.send('delete', '/api/auth/sessions/' + id);
  await close((await foreign.list())[0].id).expect(404);
  await close((await current.list())[0].id).expect(404);
  await close(second.sessionId).expect(404);
  assert.deepEqual([await foreign.status(), await current.status(), await second.status()], [200, 200, 200]);

  const target = (await second.list())[0].id;
  await close(target).unset('X-CSRF-Token').expect(403);
  await close(target).set('Origin', 'https://other.test').expect(403);
  assert.equal(await second.status(), 200);
  await close(target).expect(204);
  await close(target).expect(404);
  assert.deepEqual([await second.status(), await third.status(), await current.status()], [401, 200, 200]);
  assert.equal(history(user).filter((type) => type === 'SESSION_CLOSED').length, 1);
  assert.equal(history(stranger).includes('SESSION_CLOSED'), false);
});

it('diğerlerini kapatma mevcut oturumu ve başka kullanıcıları etkilemez', async (t) => {
  const { addUser, login, history } = await setup(t);
  const user = addUser('one', 'a', 'b');
  const current = await login(user, 'a');
  const others = [await login(user, 'a'), await login(user, 'b')];
  const foreign = await login(addUser('two', 'x'), 'x');
  const close = () => current.send('delete', '/api/auth/sessions');
  await close().unset('X-CSRF-Token').expect(403);
  assert.deepEqual((await close().expect(200)).body, { closed: 2 });
  assert.deepEqual((await close().expect(200)).body, { closed: 0 });
  for (const other of others) assert.equal(await other.status(), 401);
  assert.deepEqual([await current.status(), await foreign.status()], [200, 200]);
  assert.equal((await current.list()).length, 1);
  assert.equal(history(user).filter((type) => type === 'OTHER_SESSIONS_CLOSED').length, 1);
});

it('kapatılan oturum cookie yenilemez, yazma yapamaz ve yeniden giriş yapabilir', async (t) => {
  const { app, database, addUser, login } = await setup(t);
  const user = addUser('one', 'a');
  const current = await login(user, 'a');
  const other = await login(user, 'a');
  await current.send('delete', '/api/auth/sessions').expect(200);
  assert.equal(app.locals.sessionStore.sessions[other.sessionId].includes('authenticatedUserId'), false);
  const denied = await request(app).get('/api/auth/profile').set('Cookie', other.cookie).expect(401);
  assert.deepEqual(denied.headers['set-cookie'].map((value) => /Expires=Thu, 01 Jan 1970/.test(value)), [true]);
  for (const [method, path] of [['post', '/api/auth/logout'], ['delete', '/api/auth/sessions'], ['patch', '/api/passkeys/1']]) {
    await request(app)[method](path).set('Cookie', other.cookie).set('Origin', origin).send({}).expect(401);
  }
  assert.equal((await request(app).get('/api/auth/session').set('Cookie', other.cookie)).body.authenticated, false);
  assert.equal(await current.status(), 200);
  assert.equal(database.prepare("SELECT count(*) AS n FROM security_events WHERE event_type = 'LOGOUT'").get().n, 0);
  assert.equal(await (await login(user, 'a')).status(), 200);
});

it('eş zamanlı kapatma ve istekler tutarlıdır, iki kapatmadan biri başarılı olur', async (t) => {
  const { app, addUser, login } = await setup(t);
  const user = addUser('one', 'a');
  const current = await login(user, 'a');
  const rival = await login(user, 'a');
  const target = await login(user, 'a');
  const { id } = (await target.list())[0];
  const read = () => request(app).get('/api/auth/profile').set('Cookie', target.cookie);
  const results = await Promise.all([
    read(), current.send('delete', '/api/auth/sessions/' + id), read(), rival.send('delete', '/api/auth/sessions/' + id), read(),
  ]);
  assert.deepEqual([results[1].status, results[3].status].sort(), [204, 404]);
  for (const index of [0, 2, 4]) assert.ok([200, 401].includes(results[index].status));
  for (let count = 0; count < 3; count += 1) await read().expect(401);
  assert.equal(app.locals.sessionStore.isOpen(target.sessionId), false);
});

it('birbirini kapatan iki oturumdan en fazla biri açık kalır', async (t) => {
  const { addUser, login } = await setup(t);
  const user = addUser('one', 'a');
  const pair = [await login(user, 'a'), await login(user, 'a')];
  const results = await Promise.all(pair.map((entry) => entry.send('delete', '/api/auth/sessions')));
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 401]);
  assert.deepEqual([await pair[0].status(), await pair[1].status()].sort(), [200, 401]);
});

it('doğrulama beklerken kapatılan oturum anahtar ekleyemez ve onay alamaz', async (t) => {
  const { addUser, login, keys, hooks } = await setup(t);
  const user = addUser('one', 'a');
  const current = await login(user, 'a');
  for (const step of ['register', 'reauth']) {
    const other = await login(user, 'a');
    let run = () => other.approve({ action: 'add', name: 'Yeni' });
    if (step === 'register') {
      const { body: grant } = await run();
      const { body } = await other.send('post', '/api/passkeys/register/options', grant).expect(200);
      run = () => other.send('post', '/api/passkeys/register/verify', { token: body.token, response: { id: 'stolen' } });
    }
    hooks.management = () => {
      hooks.management = null;
      return current.send('delete', '/api/auth/sessions').expect(200);
    };
    assert.equal((await run()).status, 403);
    assert.equal(await other.status(), 401);
  }
  assert.equal(keys.countPasskeysByUserId(user.id), 1);
});

it('giriş sürerken kaldırılan Passkey ile oturum açılmaz', async (t) => {
  const { app, addUser, login, keys, authenticationService } = await setup(t);
  const user = addUser('one', 'a', 'b');
  const verify = authenticationService.verifyAuthentication.bind(authenticationService);
  authenticationService.verifyAuthentication = async (input) => {
    const result = await verify(input);
    keys.removePasskey(user.keys[1].id, user.id);
    return result;
  };
  const { status, agent } = await login(user, 'b');
  assert.equal(status, 400);
  await agent.get('/api/auth/profile').expect(401);
  assert.equal(app.locals.sessionStore.open.size, 0);
});

it('30 dakika ve 8 saat sınırları listede de geçerlidir, süresi dolan kayıt birikmez', async (t) => {
  const start = Date.parse('2030-06-10T09:00:00+03:00');
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const { app, addUser, login } = await setup(t);
  const store = app.locals.sessionStore;
  const user = addUser('one', 'a');
  const current = await login(user, 'a');
  const idle = await login(user, 'a');
  await request(app).post('/api/auth/login/options').set('Origin', origin).send({}).expect(200);
  t.mock.timers.setTime(start + 20 * minute);
  const listed = await current.list();
  assert.deepEqual(listed.map((entry) => entry.lastActiveAt), [start + 20 * minute, start]);
  assert.ok(listed.every((entry) => entry.startedAt === start));
  t.mock.timers.setTime(start + 31 * minute);
  assert.equal((await current.list()).length, 1);
  const { body } = await request(app).get('/api/auth/profile').set('Cookie', idle.cookie).expect(401);
  assert.equal(body.error, undefined);
  store.pruneExpired();
  assert.deepEqual([store.open.size, Object.keys(store.sessions).length], [1, 1]);

  const closed = await login(user, 'a');
  await current.send('delete', '/api/auth/sessions').expect(200);
  assert.equal(Object.keys(store.sessions).length, 2);
  t.mock.timers.setTime(start + 50 * minute);
  await request(app).get('/api/auth/profile').set('Cookie', closed.cookie).expect(401);
  assert.equal(await current.status(), 200);
  t.mock.timers.setTime(start + 62 * minute);
  store.pruneExpired();
  assert.deepEqual([store.open.size, Object.keys(store.sessions).length], [1, 1]);

  for (let time = 70; time < 480; time += 20) {
    t.mock.timers.setTime(start + time * minute);
    assert.equal(await current.status(), 200);
  }
  t.mock.timers.setTime(start + 480 * minute);
  assert.equal(await current.status(), 401);
  store.pruneExpired();
  assert.deepEqual([store.open.size, Object.keys(store.sessions).length], [0, 0]);
});

it('çıkış ve yeniden giriş eski kaydı listeden siler', async (t) => {
  const { app, addUser, login } = await setup(t);
  const user = addUser('one', 'a');
  const current = await login(user, 'a');
  const other = await login(user, 'a');
  await other.send('post', '/api/auth/logout').expect(204);
  assert.equal((await current.list()).length, 1);
  await current.agent.post('/api/auth/login/options').set('Origin', origin).send({}).expect(200);
  assert.equal(app.locals.sessionStore.open.size, 0);
});

it('oturum kapatma olayı yazılamasa da oturum kapanır', async (t) => {
  const { database, addUser, login } = await setup(t);
  const user = addUser('one', 'a');
  const current = await login(user, 'a');
  const other = await login(user, 'a');
  database.exec("CREATE TRIGGER fail_event BEFORE INSERT ON security_events BEGIN SELECT RAISE(ABORT, 'gizli'); END");
  const log = t.mock.method(console, 'error', () => {});
  await current.send('delete', '/api/auth/sessions').expect(200);
  assert.equal(await other.status(), 401);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [['Oturum kapatma olayı kaydedilemedi.']]);
});

it('tarayıcı ve işletim sistemi tahmini bilinmeyen değeri uydurmaz', () => {
  const cases = [
    [chromeMac, 'Chrome', 'macOS'],
    ['Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/143.0 Safari/537.36 Edg/143.0', 'Edge', 'Windows'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', 'Firefox', 'Linux'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605 Version/19.0 Mobile Safari/604.1', 'Safari', 'iOS'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605 CriOS/143.0 Mobile Safari/604.1', 'Chrome', 'iOS'],
    ['curl/8.0', null, null], [undefined, null, null],
  ];
  for (const [userAgent, browser, os] of cases) assert.deepEqual(describeClient(userAgent), { browser, os });
});
