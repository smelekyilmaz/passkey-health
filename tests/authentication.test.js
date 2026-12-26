import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { isoCBOR } from '@simplewebauthn/server/helpers';
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { closeDatabase, openDatabase } from '../src/database/connection.js';
import { applyMigrations } from '../src/database/migrate.js';
import {
  createAuthenticationVerifier,
  verifyAuthentication as verifyAuthenticationResponseWithConfig,
} from '../src/config/webauthn.js';
import { PasskeyRepository } from '../src/database/repositories/passkey.repository.js';
import { SecurityEventRepository } from '../src/database/repositories/securityEvent.repository.js';
import { UserRepository } from '../src/database/repositories/user.repository.js';
import { AuthenticationService } from '../src/services/authentication.service.js';
import { ChallengeService } from '../src/services/challenge.service.js';

const contexts = new Set();
const origin = 'http://localhost:3000';
const credentialId = 'authentication_credential';
const webAuthnUserId = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

function verifiedAuthentication(newCounter = 1) {
  return {
    verified: true,
    authenticationInfo: {
      newCounter,
      userVerified: true,
      credentialDeviceType: 'multiDevice',
      credentialBackedUp: true,
    },
  };
}

function createContext({
  challengeService,
  webauthn = {},
  authenticationRateLimitOptions,
} = {}) {
  const database = openDatabase({ databasePath: ':memory:' });
  applyMigrations(database);
  const userRepository = new UserRepository(database);
  const passkeyRepository = new PasskeyRepository(database);
  const securityEventRepository = new SecurityEventRepository(database);
  const actualChallengeService = challengeService ?? new ChallengeService();
  const authenticationService = new AuthenticationService({
    database,
    userRepository,
    passkeyRepository,
    securityEventRepository,
    challengeService: actualChallengeService,
    webauthn,
  });
  const user = userRepository.createUser({
    username: 'patient.one',
    email: 'patient@example.test',
    displayName: 'Patient One',
    webAuthnUserId,
  });
  passkeyRepository.createPasskey({
    userId: user.id,
    credentialId,
    publicKey: new Uint8Array([1, 2, 3, 4]),
    counter: 0,
    name: 'Demo Passkey',
    transports: ['internal'],
  });
  const app = createApp({
    database,
    authenticationService,
    authenticationChallengeService: actualChallengeService,
    authenticationRateLimitOptions,
  });
  const context = {
    database,
    user,
    userRepository,
    passkeyRepository,
    securityEventRepository,
    challengeService: actualChallengeService,
    authenticationService,
    app,
    agent: request.agent(app),
  };
  contexts.add(context);
  return context;
}

function beginAuthentication(context) {
  return context.agent
    .post('/api/auth/login/options')
    .set('Origin', origin)
    .send({});
}

function verifyAuthentication(context, optionsResult, response = {
  id: credentialId,
  response: { userHandle: webAuthnUserId },
}, csrfToken) {
  return context.agent
    .post('/api/auth/login/verify')
    .set('Origin', origin)
    .set('X-Authentication-CSRF', csrfToken ?? optionsResult.csrfToken)
    .send({ flowId: optionsResult.flowId, response });
}

function sessionStatus(context) {
  return context.agent.get('/api/auth/session').set('Origin', origin);
}

function countEvents(database, eventType) {
  return database.prepare(
    'SELECT COUNT(*) AS count FROM security_events WHERE event_type = ?',
  ).get(eventType).count;
}

afterEach(() => {
  for (const context of contexts) {
    context.challengeService.close();
    closeDatabase(context.database);
  }
  contexts.clear();
});

describe('İmzalı sentetik WebAuthn giriş yanıtları', () => {
  const cases = [
    ['geçerli yanıt kabul edilir', {}],
    ['yanlış challenge reddedilir', { challenge: 'd3Jvbmc' }],
    ['yanlış istemci origin değeri reddedilir', { origin: 'https://example.test' }],
    ['yanlış RP ID özeti reddedilir', { rpId: 'example.test' }],
    ['UV bayrağı olmayan yanıt reddedilir', { flags: 0x01 }],
    ['bozuk imza reddedilir', { invalidSignature: true }],
  ];
  const digest = (value) => createHash('sha256').update(value).digest();

  for (const [name, changes] of cases) {
    it(name, async () => {
      const context = createContext();
      const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
      const { x, y } = publicKey.export({ format: 'jwk' });
      // COSE EC2, ES256, P-256
      const coseKey = isoCBOR.encode(new Map([
        [1, 2], [3, -7], [-1, 1], [-2, Buffer.from(x, 'base64url')], [-3, Buffer.from(y, 'base64url')],
      ]));
      context.database.prepare('UPDATE passkeys SET public_key = ? WHERE credential_id = ?')
        .run(coseKey, credentialId);
      const { body } = await beginAuthentication(context).expect(200);
      const client = Buffer.from(JSON.stringify({
        type: 'webauthn.get', origin: changes.origin ?? origin,
        challenge: changes.challenge ?? body.options.challenge,
      }));
      // UP + UV ve 1 değerli dört baytlık sayaç
      const authData = Buffer.concat([
        digest(changes.rpId ?? 'localhost'), Buffer.from([changes.flags ?? 0x05, 0, 0, 0, 1]),
      ]);
      const signature = sign('sha256', Buffer.concat([authData, digest(client)]), privateKey);
      if (changes.invalidSignature) signature[signature.length - 1] ^= 1;
      const valid = Object.keys(changes).length === 0;
      await verifyAuthentication(context, body, {
        id: credentialId, rawId: credentialId, type: 'public-key', clientExtensionResults: {},
        response: {
          userHandle: webAuthnUserId, clientDataJSON: client.toString('base64url'),
          authenticatorData: authData.toString('base64url'), signature: signature.toString('base64url'),
        },
      }).expect(valid ? 200 : 400);
      assert.equal((await sessionStatus(context)).body.authenticated, valid);
      assert.equal(context.passkeyRepository.findPasskeyByCredentialId(credentialId).counter, valid ? 1 : 0);
    });
  }
});

describe('Passkey authentication HTTP akışı', () => {
  it('gerçek discoverable authentication seçeneklerini üretir', async () => {
    const context = createContext();
    const response = await beginAuthentication(context).expect(200);

    assert.equal(response.body.options.rpId, 'localhost');
    assert.deepEqual(response.body.options.allowCredentials, []);
    assert.equal(response.body.options.userVerification, 'required');
    assert.equal(response.body.options.timeout, 60000);
    assert.match(response.body.options.challenge, /^[A-Za-z0-9_-]+$/);
    assert.equal(response.headers['cache-control'], 'no-store');
  });

  it('gerçek verifier yapılandırılmış origin, RP ID, challenge ve stored credential kullanır', async () => {
    let options;
    const verifier = createAuthenticationVerifier(async (value) => {
      options = value;
      return { verified: false };
    });
    const response = { id: credentialId, response: { userHandle: webAuthnUserId } };
    await verifier({
      response,
      expectedChallenge: 'expected-challenge',
      credential: { id: credentialId, publicKey: new Uint8Array([1]), counter: 0 },
    });

    assert.equal(options.expectedOrigin, 'http://localhost:3000');
    assert.equal(options.expectedRPID, 'localhost');
    assert.equal(options.expectedChallenge, 'expected-challenge');
    assert.equal(options.requireUserVerification, true);
    assert.equal(options.credential.id, credentialId);
  });

  it('gerçek SimpleWebAuthn verifier sentetik response verisini reddeder', async () => {
    const context = createContext({
      webauthn: { verifyAuthentication: verifyAuthenticationResponseWithConfig },
    });
    const options = await beginAuthentication(context).expect(200);
    const response = await verifyAuthentication(context, options.body).expect(400);

    assert.equal(response.body.error.code, 'AUTHENTICATION_FAILED');
    assert.equal(countEvents(context.database, 'LOGIN_FAILED'), 1);
  });

  it('başarılı authentication session, counter, son kullanım ve success event oluşturur', async () => {
    const context = createContext({
      webauthn: { verifyAuthentication: async () => verifiedAuthentication(1) },
    });
    const options = await beginAuthentication(context).expect(200);
    const optionsCookie = options.headers['set-cookie'][0];
    const response = await verifyAuthentication(context, options.body).expect(200);
    const verifyCookie = response.headers['set-cookie'][0];

    assert.equal(response.body.success, true);
    assert.notEqual(optionsCookie, verifyCookie);
    assert.equal(context.passkeyRepository.findPasskeyByCredentialId(credentialId).counter, 1);
    assert.ok(context.passkeyRepository.findPasskeyByCredentialId(credentialId).lastUsedAt);
    assert.ok(context.userRepository.findUserById(context.user.id).lastLoginAt);
    assert.equal(countEvents(context.database, 'LOGIN_SUCCESS'), 1);

    const session = await sessionStatus(context).expect(200);
    assert.equal(session.body.authenticated, true);
  });

  it('counter=0 kullanan authenticator için başarılı authentication kabul eder', async () => {
    const context = createContext({
      webauthn: { verifyAuthentication: async () => verifiedAuthentication(0) },
    });
    const options = await beginAuthentication(context).expect(200);
    await verifyAuthentication(context, options.body).expect(200);
    assert.equal(context.passkeyRepository.findPasskeyByCredentialId(credentialId).counter, 0);
  });

  it('bilinmeyen credential, yanlış userHandle ve yanlış public key güvenli biçimde reddeder', async () => {
    const context = createContext({
      webauthn: { verifyAuthentication: async () => ({ verified: false }) },
    });
    const options = await beginAuthentication(context).expect(200);
    await verifyAuthentication(context, options.body, {
      id: 'unknown_credential',
      response: { userHandle: webAuthnUserId },
    }).expect(400);

    const second = await beginAuthentication(context).expect(200);
    await verifyAuthentication(context, second.body, {
      id: credentialId,
      response: { userHandle: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' },
    }).expect(400);

    const third = await beginAuthentication(context).expect(200);
    await verifyAuthentication(context, third.body).expect(400);

    const fourth = await beginAuthentication(context).expect(200);
    await verifyAuthentication(context, fourth.body, {
      id: 'bad credential',
      response: { userHandle: webAuthnUserId },
    }).expect(400);
    assert.equal(countEvents(context.database, 'LOGIN_FAILED'), 4);
  });

  it('süresi dolmuş ve tekrar kullanılan challenge reddeder', async () => {
    let now = 1000;
    const challengeService = new ChallengeService({ ttlMs: 300000, now: () => now });
    const context = createContext({
      challengeService,
      webauthn: { verifyAuthentication: async () => verifiedAuthentication(1) },
    });
    const options = await beginAuthentication(context).expect(200);
    now += 300000;
    await verifyAuthentication(context, options.body).expect(400);

    const fresh = await beginAuthentication(context).expect(200);
    await verifyAuthentication(context, fresh.body).expect(200);
    await verifyAuthentication(context, fresh.body).expect(400);
  });

  it('eş zamanlı replay denemelerinden yalnızca biri başarılı olur', async () => {
    const context = createContext({
      webauthn: { verifyAuthentication: async () => verifiedAuthentication(1) },
    });
    const options = await beginAuthentication(context).expect(200);
    const [first, second] = await Promise.all([
      verifyAuthentication(context, options.body),
      verifyAuthentication(context, options.body),
    ]);

    assert.deepEqual([first.status, second.status].sort(), [200, 400]);
  });

  it('yanlış CSRF ve origin isteğini reddeder', async () => {
    const context = createContext();
    const options = await beginAuthentication(context).expect(200);
    await verifyAuthentication(context, options.body, undefined, 'wrong-token').expect(400);

    const fresh = await beginAuthentication(context).expect(200);
    await context.agent
      .post('/api/auth/login/verify')
      .set('Origin', 'https://attacker.example')
      .set('X-Authentication-CSRF', fresh.body.csrfToken)
      .send({ flowId: fresh.body.flowId, response: {} })
      .expect(403);
  });

  it('rate limit ihlalini reddeder', async () => {
    const context = createContext({ authenticationRateLimitOptions: { limit: 1, windowMs: 60000 } });
    await beginAuthentication(context).expect(200);
    await beginAuthentication(context).expect(429);
  });

  it('art arda 20 başarılı giriş hız sınırına takılmaz', async () => {
    const context = createContext({
      webauthn: { verifyAuthentication: async () => verifiedAuthentication(0) },
    });
    for (let i = 0; i < 20; i += 1) {
      const options = await beginAuthentication(context).expect(200);
      await verifyAuthentication(context, options.body).expect(200);
    }
    assert.equal(countEvents(context.database, 'LOGIN_SUCCESS'), 20);
  });

  it('10 başarısız doğrulamadan sonra doğru yanıtı da 429 ile reddeder', async () => {
    let verified = false;
    const context = createContext({
      webauthn: { verifyAuthentication: async () => ({ ...verifiedAuthentication(0), verified }) },
    });
    const attempt = async (status) => {
      const options = await beginAuthentication(context).expect(200);
      return verifyAuthentication(context, options.body).expect(status);
    };
    for (let i = 0; i < 5; i += 1) await attempt(400);
    // Araya giren başarılı giriş önceki başarısız denemeleri silmez.
    verified = true;
    await attempt(200);
    verified = false;
    for (let i = 0; i < 5; i += 1) await attempt(400);

    verified = true;
    context.agent = request.agent(context.app);
    const blocked = await attempt(429);
    assert.equal(blocked.body.error.code, 'AUTHENTICATION_RATE_LIMITED');
    assert.match(blocked.body.error.message, /^Çok sayıda giriş isteği gönderildi/);
    assert.equal((await sessionStatus(context)).body.authenticated, false);
    assert.equal(countEvents(context.database, 'LOGIN_SUCCESS'), 1);
    assert.equal(countEvents(context.database, 'LOGIN_FAILED'), 10);
  });

  it('tamamlanmayan giriş başlatma istekleri 40 istekten sonra 429 alır', async () => {
    const context = createContext();
    for (let i = 0; i < 40; i += 1) await beginAuthentication(context).expect(200);
    const blocked = await beginAuthentication(context).expect(429);
    assert.equal(blocked.body.error.code, 'AUTHENTICATION_RATE_LIMITED');
  });

  it('başarısız doğrulamada authenticated session oluşturmaz', async () => {
    const context = createContext({
      webauthn: { verifyAuthentication: async () => ({ verified: false }) },
    });
    const options = await beginAuthentication(context).expect(200);
    await verifyAuthentication(context, options.body).expect(400);
    const session = await sessionStatus(context).expect(200);
    assert.equal(session.body.authenticated, false);
  });

  it('login HTML, script ve yerel WebAuthn bundle statik sunulur', async () => {
    const context = createContext();

    await request(context.app).get('/login.html').expect('Content-Type', /html/).expect(200);
    await request(context.app).get('/js/login.js').expect('Content-Type', /javascript/).expect(200);
    await request(context.app).get('/js/vendor/simplewebauthn-browser.js').expect('Content-Type', /javascript/).expect(200);
  });

  it('geçersiz counter ve eksik user verification reddeder', async () => {
    const context = createContext({
      webauthn: { verifyAuthentication: async () => ({
        verified: true,
        authenticationInfo: {
          newCounter: -1,
          userVerified: true,
          credentialDeviceType: 'multiDevice',
          credentialBackedUp: true,
        },
      }) },
    });
    const options = await beginAuthentication(context).expect(200);
    await verifyAuthentication(context, options.body).expect(400);

    const secondContext = createContext({
      webauthn: { verifyAuthentication: async () => ({
        verified: true,
        authenticationInfo: {
          newCounter: 1,
          userVerified: false,
          credentialDeviceType: 'multiDevice',
          credentialBackedUp: true,
        },
      }) },
    });
    const secondOptions = await beginAuthentication(secondContext).expect(200);
    await verifyAuthentication(secondContext, secondOptions.body).expect(400);
  });
});

async function signedIn() {
  const context = createContext({
    webauthn: { verifyAuthentication: async () => verifiedAuthentication(1) },
  });
  const options = await beginAuthentication(context).expect(200);
  const login = await verifyAuthentication(context, options.body).expect(200);
  return { ...context, before: options.headers['set-cookie'][0], cookie: login.headers['set-cookie'][0] };
}

it('anonim profili, rol uçlarını ve çıkışı reddeder', async () => {
  const { agent } = createContext();
  for (const path of ['profile', 'doctor', 'patient']) {
    await agent.get('/api/auth/' + path).expect(401);
  }
  await agent.post('/api/auth/logout').expect(401);
});

it('profil yalnızca oturum sahibinin adını ve doktorda uzmanlığını döndürür', async () => {
  const { agent, database, user, userRepository } = await signedIn();
  const other = userRepository.createUser({
    username: 'baska', email: 'baska@example.test', displayName: 'Başka Kişi',
  });
  database.prepare("UPDATE users SET role = 'doctor', specialty = 'Nöroloji' WHERE id = ?").run(other.id);
  database.prepare('UPDATE users SET display_name = ? WHERE id = ?').run('Oturum Sahibi', user.id);
  const read = async () => (await agent.get('/api/auth/profile?id=' + other.id + '&username=baska').expect(200)).body.user;

  assert.deepEqual(await read(), {
    username: user.username, role: 'patient', displayName: 'Oturum Sahibi', email: user.email, avatarColor: 'teal',
  });
  database.prepare("UPDATE users SET role = 'doctor', specialty = 'Dahiliye' WHERE id = ?").run(user.id);
  assert.deepEqual(await read(), {
    username: user.username, role: 'doctor', displayName: 'Oturum Sahibi', email: user.email, avatarColor: 'teal', specialty: 'Dahiliye', fee: null, experienceYears: null, bio: null,
  });
});

it('rolü ve hesap varlığını her istekte yeniden okur', async () => {
  const { agent, database, user } = await signedIn();
  await agent.get('/api/auth/doctor?role=doctor').expect(403);
  await agent.get('/api/auth/patient').expect(200);
  database.prepare('UPDATE users SET role = ? WHERE id = ?').run('doctor', user.id);
  await agent.get('/api/auth/doctor').expect(200);
  await agent.get('/api/auth/patient').expect(403);
  database.prepare('DELETE FROM users WHERE id = ?').run(user.id);
  await agent.get('/api/auth/profile').expect(401);
});

it('giriş öncesi cookie erişemez ve giriş cookie ayarları korunur', async () => {
  const { app, before, cookie } = await signedIn();
  assert.ok(before.split(';')[0] !== cookie.split(';')[0]);
  assert.ok(cookie.includes('HttpOnly') && cookie.includes('SameSite=Strict'));
  await request(app).get('/api/auth/profile').set('Cookie', before.split(';')[0]).expect(401);
});

it('çıkış origin ve CSRF kontrolünden sonra eski oturumu iptal eder', async () => {
  const { app, agent, cookie } = await signedIn();
  const { body } = await agent.get('/api/auth/profile').expect('Cache-Control', 'no-store').expect(200);
  const logout = () => agent.post('/api/auth/logout');
  await logout().set('Origin', origin).expect(403);
  await logout().set('Origin', origin).set('X-CSRF-Token', 'wrong').expect(403);
  await logout().set('Origin', 'https://other.test').set('X-CSRF-Token', body.csrfToken).expect(403);
  const result = await logout().set('Origin', origin).set('X-CSRF-Token', body.csrfToken).expect(204);
  assert.ok(result.headers['set-cookie'][0].includes('Expires=Thu, 01 Jan 1970'));
  await request(app).get('/api/auth/profile').set('Cookie', cookie.split(';')[0]).expect(401);
  assert.equal((await agent.get('/api/auth/session')).body.authenticated, false);
});

async function logout({ agent }) {
  const { body } = await agent.get('/api/auth/profile').expect(200);
  return agent.post('/api/auth/logout').set('Origin', origin).set('X-CSRF-Token', body.csrfToken).expect(204);
}

it('çıkış, oturum sahibine tek olay yazar ve yeniden girişte geçmişte görünür', async () => {
  const context = await signedIn();
  const { database, user, userRepository } = context;
  userRepository.createUser({ username: 'other', email: 'other@example.test' });
  // Reddedilen çıkış isteği olay üretmez.
  await context.agent.post('/api/auth/logout').set('Origin', origin).expect(403);
  assert.equal(countEvents(database, 'LOGOUT'), 0);

  await logout(context);
  assert.deepEqual(database.prepare(
    "SELECT user_id, success FROM security_events WHERE event_type = 'LOGOUT'",
  ).all(), [{ user_id: user.id, success: 1 }]);

  context.authenticationService.webauthn.verifyAuthentication = async () => verifiedAuthentication(2);
  const options = await beginAuthentication(context).expect(200);
  await verifyAuthentication(context, options.body).expect(200);
  const { body } = await context.agent.get('/api/auth/security-events').expect(200);
  assert.deepEqual(body.events.map((event) => event.eventType), ['LOGIN_SUCCESS', 'LOGOUT', 'LOGIN_SUCCESS']);
});

it('oturumsuz veya oturumu kapanmış çıkış isteği olay yazmaz', async () => {
  const context = await signedIn();
  await request(context.app).post('/api/auth/logout').set('Origin', origin).expect(401);
  assert.equal(countEvents(context.database, 'LOGOUT'), 0);
  await logout(context);
  await request(context.app).post('/api/auth/logout').set('Origin', origin)
    .set('Cookie', context.cookie.split(';')[0]).expect(401);
  assert.equal(countEvents(context.database, 'LOGOUT'), 1);
});

it('çıkış olayı yazılamasa da oturum kapanır ve hata ayrıntısız loglanır', async (t) => {
  const context = await signedIn();
  context.database.exec(`
    CREATE TRIGGER fail_logout BEFORE INSERT ON security_events WHEN NEW.event_type = 'LOGOUT'
    BEGIN SELECT RAISE(ABORT, 'synthetic-private-marker'); END
  `);
  const log = t.mock.method(console, 'error', () => {});
  const result = await logout(context);
  assert.ok(result.headers['set-cookie'][0].includes('Expires=Thu, 01 Jan 1970'));
  await request(context.app).get('/api/auth/profile').set('Cookie', context.cookie.split(';')[0]).expect(401);
  assert.equal(countEvents(context.database, 'LOGOUT'), 0);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [['Çıkış olayı kaydedilemedi.']]);
});

for (const active of [false, true]) {
  it(active ? 'etkin oturum sekiz saatte biter' : 'otuz dakika hareketsizlik oturumu bitirir', async (t) => {
    const start = Date.now();
    t.mock.timers.enable({ apis: ['Date'], now: start });
    const { app, cookie } = await signedIn();
    const profile = () => request(app).get('/api/auth/profile').set('Cookie', cookie.split(';')[0]);
    const minute = 60000;
    if (active) {
      for (let i = 20; i < 480; i += 20) {
        t.mock.timers.setTime(start + i * minute);
        await profile().expect(200);
      }
    }
    t.mock.timers.setTime(start + (active ? 480 : 30) * minute);
    await profile().expect(401);
  });
}

describe('Hesaba bağlı güvenlik geçmişi', () => {
  const path = '/api/auth/security-events';

  it('oturumsuz erişimi ve çıkış sonrası eski cookie kullanımını reddeder', async () => {
    const { app, agent, cookie } = await signedIn();
    await request(app).get(path).expect(401);
    const { body } = await agent.get('/api/auth/profile').expect(200);
    await agent.post('/api/auth/logout').set('Origin', origin)
      .set('X-CSRF-Token', body.csrfToken).expect(204);
    await request(app).get(path).set('Cookie', cookie.split(';')[0]).expect(401);
  });

  it('yalnızca oturum sahibinin olay türünü ve zamanını verir', async () => {
    const { agent, user, userRepository, securityEventRepository: events } = await signedIn();
    const other = userRepository.createUser({ username: 'other', email: 'other@example.test' });
    events.createSecurityEvent({ userId: other.id, eventType: 'PASSKEY_REMOVED', success: true });
    events.createSecurityEvent({ userId: null, eventType: 'LOGIN_FAILED', success: false });
    events.createSecurityEvent({ userId: user.id, eventType: 'PASSKEY_RENAMED', success: true });
    const result = await agent.get(path).query({ userId: other.id, role: 'doctor' })
      .expect('Cache-Control', 'no-store').expect(200);
    const expected = events.findSecurityEventsByUserId(user.id)
      .map(({ eventType, createdAt }) => ({ eventType, createdAt }));
    assert.deepEqual(result.body, { events: expected });
    assert.deepEqual(expected.map((entry) => entry.eventType), ['PASSKEY_RENAMED', 'LOGIN_SUCCESS']);
  });

  it('her iki rol için en yeni 50 kaydı sıralar, okuma yeni olay üretmez', async () => {
    const { agent, user, database, securityEventRepository: events } = await signedIn();
    const now = Date.now();
    for (let index = 0; index < 52; index++) {
      events.createSecurityEvent({
        userId: user.id, eventType: 'PASSKEY_FAILED', success: false, createdAt: now + index,
      });
    }
    const first = await agent.get(path).expect(200);
    database.prepare('UPDATE users SET role = ? WHERE id = ?').run('doctor', user.id);
    const second = await agent.get(path).expect(200);
    assert.deepEqual(first.body, second.body);
    assert.equal(first.body.events.length, 50);
    assert.equal(first.body.events[0].createdAt, now + 51);
    assert.equal(first.body.events.at(-1).createdAt, now + 2);
    assert.equal(events.findSecurityEventsByUserId(user.id, { limit: 100 }).length, 53);
  });

  it('kayıt yoksa geçmiş üretmez ve POST ile yazmaya izin vermez', async () => {
    const { agent, user, database } = await signedIn();
    database.prepare('DELETE FROM security_events WHERE user_id = ?').run(user.id);
    await agent.post(path).set('Origin', origin).send({ eventType: 'LOGIN_SUCCESS' }).expect(404);
    await agent.get(path).expect(200, { events: [] });
  });
});
