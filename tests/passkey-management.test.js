import assert from 'node:assert/strict';
import { it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/database/connection.js';
import { applyMigrations } from '../src/database/migrate.js';
import { UserRepository } from '../src/database/repositories/user.repository.js';
import { PasskeyRepository } from '../src/database/repositories/passkey.repository.js';
import { SecurityEventRepository } from '../src/database/repositories/securityEvent.repository.js';
import { AuthenticationService } from '../src/services/authentication.service.js';
import { ChallengeService } from '../src/services/challenge.service.js';
import { config } from '../src/config/env.js';

const origin = config.expectedOrigin;
const base = '/api/passkeys';
const add = { action: 'add', name: 'Yedek' };
const remove = (id) => ({ action: 'remove', id });
const publicKey = new Uint8Array([1, 2, 3]);

// Yalnızca imza doğrulayıcıları taklit edilir. Challenge ve HTTP oturumları gerçektir.
async function setup(t) {
  const database = openDatabase({ databasePath: ':memory:' });
  applyMigrations(database);
  const users = new UserRepository(database);
  const keys = new PasskeyRepository(database);
  const events = new SecurityEventRepository(database);
  const user = users.createUser({ username: 'one', email: 'one@example.test' });
  const other = users.createUser({ username: 'two', email: 'two@example.test' });
  const insert = (owner, id) => keys.createPasskey({
    userId: owner.id, name: id, credentialId: id, publicKey,
  });
  const first = insert(user, 'first');
  const foreign = insert(other, 'foreign');
  const challengeService = new ChallengeService();
  const webauthn = {
    verifyAuthentication: async ({ expectedChallenge, response }) => ({
      verified: expectedChallenge === response.challenge,
      authenticationInfo: { userVerified: true, newCounter: 0 },
    }),
    verifyRegistration: async ({ expectedChallenge, response }) => ({
      verified: expectedChallenge === response.challenge,
      registrationInfo: { userVerified: true, credential: { id: response.id, publicKey, counter: 0 } },
    }),
  };
  const authenticationService = new AuthenticationService({
    database, userRepository: users, passkeyRepository: keys, securityEventRepository: events,
    challengeService, webauthn,
  });
  const app = createApp({
    database, authenticationService, authenticationChallengeService: challengeService,
    managementWebauthn: webauthn,
  });
  t.after(() => {
    challengeService.close();
    app.locals.challengeService.close();
    database.close();
  });

  const assertion = (challenge, id = 'first') => ({
    challenge, id, response: { userHandle: user.webAuthnUserId },
  });
  async function login(id = 'first', status = 200) {
    const agent = request.agent(app);
    const { body } = await agent.post('/api/auth/login/options').set('Origin', origin).send({}).expect(200);
    await agent.post('/api/auth/login/verify').set('Origin', origin)
      .set('X-Authentication-CSRF', body.csrfToken)
      .send({ flowId: body.flowId, response: assertion(body.options.challenge, id) }).expect(status);
    if (status !== 200) return;
    const profile = await agent.get('/api/auth/profile').expect(200);
    const send = (path, data, method = 'post') => agent[method](base + path)
      .set('Origin', origin).set('X-CSRF-Token', profile.body.csrfToken).send(data);
    async function approve(target) {
      const { body: start } = await send('/reauth/options', target).expect(200);
      const { body: grant } = await send('/reauth/verify', {
        token: start.token, response: assertion(start.options.challenge, id),
      }).expect(200);
      return grant;
    }
    return { agent, send, approve };
  }
  return {
    app, database, user, first, foreign, keys, login, assertion, insert,
    history: () => events.findSecurityEventsByUserId(user.id).map((event) => event.eventType),
    ...await login(),
  };
}

it('liste oturum gerektirir ve yalnızca sahibine güvenli alanlar döndürür', async (t) => {
  const { app, agent, first } = await setup(t);
  await request(app).get(base).expect(401);
  const { body } = await agent.get(base).expect('Cache-Control', 'no-store').expect(200);
  assert.equal(body.passkeys.length, 1);
  assert.equal(body.passkeys[0].id, first.id);
  assert.deepEqual(Object.keys(body.passkeys[0]).sort(),
    ['backedUp', 'createdAt', 'deviceType', 'id', 'lastUsedAt', 'name']);
});

it('başkasının anahtarı değiştirilemez veya kaldırma hedefi seçilemez', async (t) => {
  const { send, foreign, first, approve } = await setup(t);
  await send('/' + foreign.id, { name: 'x' }, 'patch').expect(404);
  await send('/reauth/options', remove(foreign.id)).expect(404);
  await send('/' + foreign.id, await approve(remove(first.id)), 'delete').expect(403);
});

it('isim, CSRF ve origin denetlenir, olaylar kaydedilir', async (t) => {
  const { send, first, agent, history } = await setup(t);
  const path = '/' + first.id;
  const rename = (name) => send(path, { name }, 'patch');
  await rename('   ').expect(400);
  await rename('a'.repeat(81)).expect(400);
  await rename('a\nb').expect(400);
  await rename('x').set('Origin', 'https://other.test').expect(403);
  await rename('x').unset('X-CSRF-Token').expect(403);
  await rename('  Yeni ad  ').expect(204);
  assert.equal((await agent.get(base)).body.passkeys[0].name, 'Yeni ad');
  assert.deepEqual(history().slice(0, 2), ['PASSKEY_RENAMED', 'PASSKEY_FAILED']);
});

it('ikinci kayıt aynı userHandle kullanır, mevcut anahtarı dışlar ve tekrar kullanılamaz', async (t) => {
  const { send, approve, user, database, keys, history } = await setup(t);
  const grant = await approve(add);
  const { body } = await send('/register/options', grant).expect(200);
  await send('/register/options', grant).expect(403);
  assert.equal(body.options.user.id, user.webAuthnUserId);
  assert.equal(body.options.authenticatorSelection.residentKey, 'required');
  assert.equal(body.options.authenticatorSelection.userVerification, 'required');
  assert.deepEqual(body.options.excludeCredentials.map((entry) => entry.id), ['first']);
  const verify = () => send('/register/verify', {
    token: body.token, response: { id: 'second', challenge: body.options.challenge },
  });
  await verify().expect(201);
  await verify().expect(403);
  assert.equal(keys.countPasskeysByUserId(user.id), 2);
  assert.equal(database.prepare('SELECT count(*) AS count FROM users').get().count, 2);
  assert.ok(history().includes('PASSKEY_ADDED'));
});

it('duplicate credential ve geçersiz kayıt challenge reddedilir', async (t) => {
  const { send, approve } = await setup(t);
  for (const id of ['first', 'second']) {
    const { body } = await send('/register/options', await approve(add)).expect(200);
    await send('/register/verify', {
      token: body.token, response: { id, challenge: id === 'first' ? body.options.challenge : 'wrong' },
    }).expect(id === 'first' ? 409 : 400);
  }
});

it('başkasının anahtarı, yanlış challenge ve reauth replay reddedilir', async (t) => {
  const { send, assertion } = await setup(t);
  for (const id of ['foreign', 'first']) {
    const { body } = await send('/reauth/options', add).expect(200);
    await send('/reauth/verify', {
      token: body.token, response: assertion(id === 'first' ? 'wrong' : body.options.challenge, id),
    }).expect(id === 'first' ? 400 : 403);
    await send('/reauth/verify', { token: body.token, response: assertion(body.options.challenge) }).expect(403);
  }
});

it('yetki oturuma, işleme ve hedefe bağlıdır, tek kullanımlıktır', async (t) => {
  const { login, send, approve, first } = await setup(t);
  const second = await login();
  await send('/register/options', {}).expect(403);
  await send('/' + first.id, {}, 'delete').expect(403);
  const grant = await approve(add);
  await second.send('/register/options', grant).expect(403);
  await send('/' + first.id, grant, 'delete').expect(403);
  await send('/register/options', grant).expect(403);
  await send('/register/options', await approve(remove(first.id))).expect(403);
  await send('/reauth/options', add).set('X-CSRF-Token', 'wrong').expect(403);
});

it('işlem yetkisi 60 saniye sonra geçersizdir', async (t) => {
  const { approve, send } = await setup(t);
  const grant = await approve(add);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 61000 });
  await send('/register/options', grant).expect(403);
});

it('son geçiş anahtarı doğrulama sonrası da korunur', async (t) => {
  const { first, send, approve } = await setup(t);
  await send('/' + first.id, await approve(remove(first.id)), 'delete').expect(409);
});

it('iki oturum eş zamanlı silse bile bir anahtar kalır, silinenle giriş yapılamaz', async (t) => {
  const context = await setup(t);
  const { insert, first, user, login, keys, history } = context;
  const second = insert(user, 'second');
  const otherSession = await login('second');
  const a = await context.approve(remove(first.id));
  const b = await otherSession.approve(remove(second.id));
  const results = await Promise.all([
    context.send('/' + first.id, a, 'delete'),
    otherSession.send('/' + second.id, b, 'delete'),
  ]);
  assert.deepEqual(results.map((result) => result.status).sort(), [204, 409]);
  assert.equal(keys.countPasskeysByUserId(user.id), 1);
  assert.equal(history().filter((type) => type === 'PASSKEY_REMOVED').length, 1);
  await login(results[0].status === 204 ? 'first' : 'second', 400);
});

it('olay yazılamazsa değişiklik geri alınır ve hassas hata ayrıntıları döndürülmez', async (t) => {
  const { database, send, first, agent, history } = await setup(t);
  database.exec(`
    CREATE TRIGGER fail_rename BEFORE INSERT ON security_events
    WHEN NEW.event_type = 'PASSKEY_RENAMED'
    BEGIN SELECT RAISE(ABORT, 'internal failure'); END;
  `);
  const result = await send('/' + first.id, { name: 'Yeni' }, 'patch').expect(500);
  assert.equal(result.body.message, 'İşlem tamamlanamadı.');
  assert.equal((await agent.get(base)).body.passkeys[0].name, 'first');
  assert.equal(history()[0], 'PASSKEY_FAILED');
});

it('geçerli onay bile yanlış origin veya CSRF ile silme yetkisi vermez', async (t) => {
  const { first, insert, user, send, approve, keys } = await setup(t);
  insert(user, 'second');
  const grant = await approve(remove(first.id));
  const erase = () => send('/' + first.id, grant, 'delete');
  await erase().unset('Origin').expect(403);
  await erase().unset('X-CSRF-Token').expect(403);
  assert.equal(keys.countPasskeysByUserId(user.id), 2);
  await erase().expect(204);
  await erase().expect(403);
});
