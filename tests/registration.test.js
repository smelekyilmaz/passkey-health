import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { closeDatabase, openDatabase } from '../src/database/connection.js';
import { applyMigrations } from '../src/database/migrate.js';
import {
  createRegistrationVerifier,
  relyingParty,
  verifyRegistration as verifyRegistrationResponseWithConfig,
} from '../src/config/webauthn.js';
import { PasskeyRepository } from '../src/database/repositories/passkey.repository.js';
import { SecurityEventRepository } from '../src/database/repositories/securityEvent.repository.js';
import { DoctorInviteRepository } from '../src/database/repositories/doctorInvite.repository.js';
import { UserRepository } from '../src/database/repositories/user.repository.js';
import { ChallengeService } from '../src/services/challenge.service.js';
import { RegistrationService } from '../src/services/registration.service.js';

const contexts = new Set();
const origin = 'http://localhost:3000';
const validInput = {
  username: 'patient.one',
  email: 'patient@example.test',
  displayName: 'Patient One',
  passkeyName: 'Kişisel Passkey',
};

afterEach(() => {
  for (const context of contexts) {
    context.challengeService.close();
    closeDatabase(context.database);
  }
  contexts.clear();
});

function createContext({ rateLimitOptions, webauthn = {}, securityEventRepository, challengeService: injectedChallengeService } = {}) {
  const database = openDatabase({ databasePath: ':memory:' });
  applyMigrations(database);
  const userRepository = new UserRepository(database);
  const passkeyRepository = new PasskeyRepository(database);
  const actualSecurityEvents = new SecurityEventRepository(database);
  const challengeService = injectedChallengeService ?? new ChallengeService();
  const registrationService = new RegistrationService({
    database,
    userRepository,
    passkeyRepository,
    securityEventRepository: securityEventRepository ?? actualSecurityEvents,
    challengeService,
    webauthn,
  });
  const app = createApp({
    database,
    registrationService,
    challengeService,
    registrationRateLimitOptions: rateLimitOptions,
  });
  const context = {
    database,
    userRepository,
    passkeyRepository,
    securityEventRepository: actualSecurityEvents,
    challengeService,
    registrationService,
    app,
    agent: request.agent(app),
  };
  contexts.add(context);
  return context;
}

function beginRegistration(context, input = validInput) {
  return context.agent
    .post('/api/auth/register/options')
    .set('Origin', origin)
    .send(input);
}

function verifyRegistration(context, optionsResult, response = { id: 'synthetic-response' }, csrfToken) {
  return context.agent
    .post('/api/auth/register/verify')
    .set('Origin', origin)
    .set('X-Registration-CSRF', csrfToken ?? optionsResult.csrfToken)
    .send({ flowId: optionsResult.flowId, response });
}

function verifiedRegistration() {
  return {
    verified: true,
    registrationInfo: {
      userVerified: true,
      credentialDeviceType: 'multiDevice',
      credentialBackedUp: false,
      aaguid: 'verified-test-aaguid',
      credential: {
        id: 'synthetic_credential_id',
        publicKey: new Uint8Array([0, 1, 2, 127, 128, 255]),
        counter: 0,
        transports: ['internal', 'hybrid'],
      },
    },
  };
}

describe('Passkey registration HTTP akışı', () => {
  it('gerçek SimpleWebAuthn seçeneklerini, discoverable credential ve userID ile üretir; kalıcı kullanıcı yazmaz', async () => {
    const context = createContext();
    const response = await beginRegistration(context).expect(200);
    const options = response.body.options;

    assert.equal(response.body.success, true);
    assert.equal(options.rp.id, 'localhost');
    assert.equal(options.rp.name, 'Passkey Health');
    assert.equal(options.user.name, validInput.username);
    assert.equal(options.user.displayName, validInput.displayName);
    assert.equal(options.attestation, 'none');
    assert.equal(options.authenticatorSelection.residentKey, 'required');
    assert.equal(options.authenticatorSelection.userVerification, 'required');
    assert.equal('authenticatorAttachment' in options.authenticatorSelection, false);
    assert.match(options.challenge, /^[A-Za-z0-9_-]+$/);
    assert.equal(Buffer.from(options.user.id, 'base64url').byteLength, 32);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.match(response.headers['set-cookie'][0], /HttpOnly/i);
    assert.match(response.headers['set-cookie'][0], /SameSite=Strict/i);
    assert.equal(context.userRepository.findUserByUsername(validInput.username), null);
    assert.equal(context.passkeyRepository.countPasskeysByUserId(1), 0);
  });

  it('ardışık kayıt seçeneklerinde farklı challenge ve userID üretir', async () => {
    const context = createContext();
    const first = await beginRegistration(context).expect(200);
    const second = await beginRegistration(context, { ...validInput, username: 'patient.two', email: 'patient2@example.test' }).expect(200);

    assert.notEqual(first.body.options.challenge, second.body.options.challenge);
    assert.notEqual(first.body.options.user.id, second.body.options.user.id);
  });

  it('verifier yapılandırılmış origin/RP ID, beklenen challenge ve zorunlu UV kullanır', async () => {
    let verificationOptions;
    const verifier = createRegistrationVerifier(async (options) => {
      verificationOptions = options;
      return { verified: false };
    });
    const responsePayload = { id: 'response-id' };
    await verifier({ response: responsePayload, expectedChallenge: 'expected-challenge' });

    assert.equal(verificationOptions.response, responsePayload);
    assert.equal(verificationOptions.expectedChallenge, 'expected-challenge');
    assert.equal(verificationOptions.expectedOrigin, relyingParty.origin);
    assert.equal(verificationOptions.expectedRPID, relyingParty.id);
    assert.equal(verificationOptions.requireUserVerification, true);
  });

  it('gerçek SimpleWebAuthn verifier sentetik/geçersiz response verisini reddeder', async () => {
    await assert.rejects(
      verifyRegistrationResponseWithConfig({
        response: { id: 'invalid' },
        expectedChallenge: 'expected-challenge',
      }),
    );
  });

  it('eksik username, hatalı e-posta ve sınırı aşan girdileri reddeder', async () => {
    const context = createContext();

    await beginRegistration(context, { ...validInput, username: '' }).expect(400);
    await beginRegistration(context, { ...validInput, email: 'invalid-email' }).expect(400);
    await beginRegistration(context, { ...validInput, displayName: 'x'.repeat(81) }).expect(400);
    await beginRegistration(context, { ...validInput, passkeyName: 'x'.repeat(81) }).expect(400);
    assert.equal(context.database.prepare('SELECT COUNT(*) AS count FROM users').get().count, 0);
  });

  it('mevcut username veya email için genel çakışma yanıtı verir', async () => {
    const context = createContext();
    context.userRepository.createUser({ username: 'patient.one', email: 'existing@example.test' });
    const usernameConflict = await beginRegistration(context).expect(409);
    const emailConflict = await beginRegistration(context, {
      ...validInput,
      username: 'another.patient',
      email: 'EXISTING@example.test',
    }).expect(409);

    assert.equal(usernameConflict.body.error.code, 'REGISTRATION_UNAVAILABLE');
    assert.equal(emailConflict.body.error.code, 'REGISTRATION_UNAVAILABLE');
    assert.equal(usernameConflict.body.error.message.includes('username'), false);
  });

  it('options olmadan verification reddedilir ve kalıcı kayıt oluşmaz', async () => {
    const context = createContext();
    const response = await context.agent
      .post('/api/auth/register/verify')
      .set('Origin', origin)
      .set('X-Registration-CSRF', 'missing')
      .send({ flowId: 'missing', response: {} })
      .expect(400);

    assert.equal(response.body.error.code, 'REGISTRATION_CHALLENGE_INVALID');
    assert.equal(context.database.prepare('SELECT COUNT(*) AS count FROM users').get().count, 0);
  });

  it('yanlış origin ve JSON olmayan içerik isteklerini reddeder', async () => {
    const context = createContext();
    const originResponse = await context.agent
      .post('/api/auth/register/options')
      .set('Origin', 'https://attacker.example')
      .send(validInput)
      .expect(403);
    const contentTypeResponse = await context.agent
      .post('/api/auth/register/options')
      .set('Origin', origin)
      .type('form')
      .send(validInput)
      .expect(415);

    assert.equal(originResponse.body.error.code, 'REQUEST_ORIGIN_REJECTED');
    assert.equal(contentTypeResponse.headers['cache-control'], 'no-store');
    assert.equal(context.database.prepare('SELECT COUNT(*) AS count FROM users').get().count, 0);
  });

  it('bozuk JSON isteğinde no-store uygular ve parser ayrıntısını sızdırmaz', async () => {
    const context = createContext();
    const response = await context.agent
      .post('/api/auth/register/options')
      .set('Origin', origin)
      .set('Content-Type', 'application/json')
      .send('{bad-json')
      .expect(400);

    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(response.body.error.message, 'Kayıt isteği geçerli JSON biçiminde değil.');
    assert.equal(response.body.error.message.includes('JSON at position'), false);
  });

  it('options challenge ve CSRF bilgisi yanlış token ile doğrulanamaz', async () => {
    const context = createContext();
    const options = await beginRegistration(context).expect(200);
    const response = await verifyRegistration(context, options.body, {}, 'wrong-token').expect(400);

    assert.equal(response.body.error.code, 'REGISTRATION_CHALLENGE_INVALID');
    assert.equal(context.database.prepare('SELECT COUNT(*) AS count FROM users').get().count, 0);
  });

  it('süresi dolmuş challenge doğrulama endpointinde reddedilir', async () => {
    let now = 1000;
    const challengeService = new ChallengeService({ ttlMs: 300000, now: () => now });
    const context = createContext({ challengeService });
    const options = await beginRegistration(context).expect(200);
    now += 300000;

    const response = await verifyRegistration(context, options.body).expect(400);
    assert.equal(response.body.error.code, 'REGISTRATION_CHALLENGE_INVALID');
    assert.equal(context.database.prepare('SELECT COUNT(*) AS count FROM users').get().count, 0);
  });

  it('başka session challenge kullanamaz, doğru session daha sonra tamamlayabilir', async () => {
    const context = createContext({
      webauthn: { verifyRegistration: async () => verifiedRegistration() },
    });
    const options = await beginRegistration(context).expect(200);
    const otherBrowser = request.agent(context.app);
    const rejected = await otherBrowser
      .post('/api/auth/register/verify')
      .set('Origin', origin)
      .set('X-Registration-CSRF', options.body.csrfToken)
      .send({ flowId: options.body.flowId, response: { id: 'synthetic-response' } })
      .expect(400);

    assert.equal(rejected.body.error.code, 'REGISTRATION_CHALLENGE_INVALID');
    assert.equal(context.database.prepare('SELECT COUNT(*) AS count FROM users').get().count, 0);
    await verifyRegistration(context, options.body).expect(201);
  });

  it('doğrulama hatasında kullanıcı ve Passkey oluşturmaz', async () => {
    const context = createContext({
      webauthn: { verifyRegistration: async () => ({ verified: false }) },
    });
    const options = await beginRegistration(context).expect(200);
    const response = await verifyRegistration(context, options.body).expect(400);

    assert.equal(response.body.error.code, 'REGISTRATION_VERIFICATION_FAILED');
    assert.equal(context.database.prepare('SELECT COUNT(*) AS count FROM users').get().count, 0);
    assert.equal(context.database.prepare('SELECT COUNT(*) AS count FROM passkeys').get().count, 0);
    assert.equal(context.database.prepare("SELECT COUNT(*) AS count FROM security_events WHERE event_type = 'REGISTER_FAILED'").get().count, 1);
  });

  it('kullanıcı doğrulaması bulunmayan doğrulama sonucunda kayıt oluşturmaz', async () => {
    const context = createContext({
      webauthn: { verifyRegistration: async () => ({ ...verifiedRegistration(), registrationInfo: { ...verifiedRegistration().registrationInfo, userVerified: false } }) },
    });
    const options = await beginRegistration(context).expect(200);

    const response = await verifyRegistration(context, options.body).expect(400);
    assert.equal(response.body.error.code, 'REGISTRATION_VERIFICATION_FAILED');
    assert.equal(context.database.prepare('SELECT COUNT(*) AS count FROM users').get().count, 0);
  });

  it('başarılı doğrulama userID eşleşmesiyle kullanıcı, Passkey ve success olayını atomik yazar', async () => {
    const context = createContext({
      webauthn: { verifyRegistration: async () => verifiedRegistration() },
    });
    const options = await beginRegistration(context).expect(200);
    const response = await verifyRegistration(context, options.body).expect(201);
    const user = context.userRepository.findUserByUsername(validInput.username);
    const credential = context.passkeyRepository.findPasskeyByCredentialId('synthetic_credential_id');

    assert.deepEqual(response.body, { success: true, message: 'Passkey kaydınız başarıyla oluşturuldu.' });
    assert.equal(user.webAuthnUserId, options.body.options.user.id);
    assert.equal(credential.userId, user.id);
    assert.deepEqual(credential.publicKey, new Uint8Array([0, 1, 2, 127, 128, 255]));
    assert.equal(credential.counter, 0);
    assert.equal(credential.name, undefined);
    assert.equal(context.passkeyRepository.findPasskeysByUserId(user.id)[0].name, validInput.passkeyName);
    assert.equal(context.database.prepare("SELECT COUNT(*) AS count FROM security_events WHERE event_type = 'REGISTER_SUCCESS' AND success = 1").get().count, 1);
    assert.equal(JSON.stringify(response.body).includes('publicKey'), false);
    assert.equal(JSON.stringify(response.body).includes('credentialId'), false);
    assert.equal(JSON.stringify(response.body).includes('synthetic_credential_id'), false);
  });

  it('success olayı yazılamazsa transaction kullanıcı ve Passkey kayıtlarını rollback eder', async () => {
    const database = openDatabase({ databasePath: ':memory:' });
    applyMigrations(database);
    const userRepository = new UserRepository(database);
    const passkeyRepository = new PasskeyRepository(database);
    const actualEvents = new SecurityEventRepository(database);
    const securityEventRepository = {
      createSecurityEvent(event) {
        if (event.eventType === 'REGISTER_SUCCESS') {
          throw new Error('test persistence failure');
        }
        return actualEvents.createSecurityEvent(event);
      },
    };
    const challengeService = new ChallengeService();
    const registrationService = new RegistrationService({
      database,
      userRepository,
      passkeyRepository,
      securityEventRepository,
      challengeService,
      webauthn: { verifyRegistration: async () => verifiedRegistration() },
    });
    const app = createApp({ database, registrationService, challengeService });
    const context = { database, challengeService, agent: request.agent(app) };
    contexts.add(context);
    const options = await beginRegistration(context).expect(200);

    await verifyRegistration(context, options.body).expect(500);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM users').get().count, 0);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM passkeys').get().count, 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM security_events WHERE event_type = 'REGISTER_FAILED'").get().count, 1);
  });

  it('aynı credential ID ikinci kez kaydedilirse yeni kullanıcı transaction içinde rollback olur', async () => {
    const context = createContext({
      webauthn: { verifyRegistration: async () => verifiedRegistration() },
    });
    const existingUser = context.userRepository.createUser({ username: 'existing', email: 'existing@example.test' });
    context.passkeyRepository.createPasskey({
      userId: existingUser.id,
      credentialId: 'synthetic_credential_id',
      publicKey: new Uint8Array([1, 2, 3]),
      name: 'Existing',
    });
    const options = await beginRegistration(context).expect(200);

    await verifyRegistration(context, options.body).expect(409);
    assert.equal(context.database.prepare('SELECT COUNT(*) AS count FROM users').get().count, 1);
    assert.equal(context.database.prepare('SELECT COUNT(*) AS count FROM passkeys').get().count, 1);
  });

  it('rate limit kayıt isteklerini sınırlar', async () => {
    const context = createContext({ rateLimitOptions: { limit: 1, windowMs: 60000 } });

    await beginRegistration(context).expect(200);
    const response = await beginRegistration(context, {
      ...validInput,
      username: 'second.patient',
      email: 'second@example.test',
    }).expect(429);
    assert.equal(response.body.error.code, 'REGISTRATION_RATE_LIMITED');
  });

  it('register HTML, registration script ve yalnızca vendor bundle statik sunulur', async () => {
    const context = createContext();

    await request(context.app).get('/register.html').expect('Content-Type', /html/).expect(200);
    await request(context.app).get('/css/register.css').expect('Content-Type', /text\/css/).expect(200);
    await request(context.app).get('/js/register.js').expect('Content-Type', /javascript/).expect(200);
    await request(context.app).get('/js/vendor/simplewebauthn-browser.js').expect('Content-Type', /javascript/).expect(200);
    await request(context.app).get('/node_modules/@simplewebauthn/browser/dist/bundle/index.umd.min.js').expect(404);
  });
});
it('genel kayıt doctor seçimini yok sayar', async () => {
  const context = createContext({
    webauthn: { verifyRegistration: async () => verifiedRegistration() },
  });
  const options = await beginRegistration(context, { ...validInput, role: 'doctor' }).expect(200);
  await verifyRegistration(context, options.body).expect(201);
  assert.equal(context.database.prepare('SELECT role FROM users').get().role, 'patient');
});

describe('Davetli doktor kaydı', () => {
  function setup() {
    const context = createContext({ webauthn: { verifyRegistration: async () => verifiedRegistration() } });
    const invites = new DoctorInviteRepository(context.database);
    const inviteCode = invites.issue();
    const input = { ...validInput, specialty: ' Kardiyoloji ', inviteCode };
    return { context, invites, input };
  }

  function start(context, input) {
    return context.agent.post('/api/auth/register/doctor/options').set('Origin', origin).send(input);
  }

  it('davet özeti saklanır, kod yanıta dönmez ve yalnızca doğrulama sonrası tüketilir', async () => {
    const { context, invites, input } = setup();
    const { database } = context;
    const options = await start(context, input).expect(200);
    assert.ok(!options.text.includes(input.inviteCode));
    assert.ok(!database.serialize().includes(Buffer.from(input.inviteCode)));
    assert.ok(invites.findActive(input.inviteCode));
    assert.equal(database.prepare('SELECT count(*) AS n FROM users').get().n, 0);
    await verifyRegistration(context, options.body).expect(201);
    assert.deepEqual(database.prepare('SELECT role, specialty FROM users').get(),
      { role: 'doctor', specialty: 'Kardiyoloji' });
    assert.equal(invites.findActive(input.inviteCode), null);
    await start(context, input).expect(400);
  });

  it('eksik, bilinmeyen ve süresi dolmuş davetler ile eksik doktor bilgilerini reddeder', async () => {
    const { context, input } = setup();
    for (const fields of [{ inviteCode: undefined }, { inviteCode: 'x'.repeat(43) },
      { specialty: ' ' }, { specialty: 'a'.repeat(81) }, { displayName: '' }]) {
      await start(context, { ...input, ...fields }).expect(400);
    }
    context.database.prepare('UPDATE doctor_invites SET expires_at = ?').run(Date.now());
    await start(context, input).expect(400);
  });

  it('WebAuthn sırasında süresi dolan kodla hesap açılmaz', async () => {
    const { context, input } = setup();
    const { body } = await start(context, input).expect(200);
    context.database.prepare('UPDATE doctor_invites SET expires_at = ?').run(Date.now());
    await verifyRegistration(context, body).expect(400);
    assert.equal(context.database.prepare('SELECT count(*) AS n FROM users').get().n, 0);
  });

  it('iki ayrı oturum aynı daveti eş zamanlı doğruladığında yalnızca biri başarılı olur', async () => {
    const { context, input } = setup();
    const other = { agent: request.agent(context.app) };
    const first = await start(context, input).expect(200);
    const second = await start(other, { ...input, username: 'second', email: 'second@example.test' }).expect(200);
    const results = await Promise.all([
      verifyRegistration(context, first.body), verifyRegistration(other, second.body),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 400]);
    assert.equal(results.find((r) => r.status === 400).body.error.code, 'INVALID_INVITATION');
    assert.equal(context.database.prepare("SELECT count(*) AS n FROM users WHERE role = 'doctor'").get().n, 1);
  });

  it('başarısız WebAuthn ve kayıt hatası daveti tüketmez', async () => {
    const { context, input, invites } = setup();
    context.registrationService.webauthn.verifyRegistration = async () => ({ verified: false });
    const first = await start(context, input).expect(200);
    await verifyRegistration(context, first.body).expect(400);
    assert.ok(invites.findActive(input.inviteCode));
    context.registrationService.webauthn.verifyRegistration = async () => verifiedRegistration();
    context.database.exec("CREATE TRIGGER fail_insert BEFORE INSERT ON passkeys BEGIN SELECT RAISE(ABORT, 'test'); END");
    const second = await start(context, input).expect(200);
    await verifyRegistration(context, second.body).expect(500);
    assert.ok(invites.findActive(input.inviteCode));
    assert.equal(context.database.prepare('SELECT count(*) AS n FROM users').get().n, 0);
  });

  it('hasta kaydında davet ve rol alanları yetki vermez', async () => {
    const { context, input, invites } = setup();
    const { body } = await beginRegistration(context, { ...input, role: 'doctor', doctor: true }).expect(200);
    await verifyRegistration(context, body).expect(201);
    assert.deepEqual(context.database.prepare('SELECT role, specialty FROM users').get(),
      { role: 'patient', specialty: null });
    assert.ok(invites.findActive(input.inviteCode));
  });
});
