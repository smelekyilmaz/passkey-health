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
