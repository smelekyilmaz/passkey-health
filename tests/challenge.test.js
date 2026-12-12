import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { ChallengeService, createOpaqueToken } from '../src/services/challenge.service.js';

const services = new Set();

afterEach(() => {
  for (const service of services) {
    service.close();
  }
  services.clear();
});

function createService(options) {
  const service = new ChallengeService(options);
  services.add(service);
  return service;
}

function createEntry(service, overrides = {}) {
  const entry = {
    sessionId: 'session-one',
    flowId: 'flow-one',
    challenge: createOpaqueToken(),
    csrfToken: createOpaqueToken(),
    registrationData: { username: 'patient', webAuthnUserId: createOpaqueToken() },
    ...overrides,
  };
  service.create(entry);
  return entry;
}

describe('ChallengeService', () => {
  it('challenge durumunu doğru session ve flow ID ile tek kez tüketir', () => {
    const service = createService();
    const entry = createEntry(service);

    const consumed = service.consume(entry);
    assert.equal(consumed.challenge, entry.challenge);
    assert.equal(consumed.registrationData.webAuthnUserId, entry.registrationData.webAuthnUserId);
    assert.equal(service.consume(entry), null);
  });

  it('başka session veya flow kimliğinden challenge tüketimine izin vermez', () => {
    const service = createService();
    const entry = createEntry(service);

    assert.equal(service.consume({ ...entry, sessionId: 'session-two' }), null);
    assert.equal(service.consume({ ...entry, flowId: 'different-flow' }), null);
    assert.equal(service.consume(entry).challenge, entry.challenge);
  });

  it('yanlış CSRF token challenge kaydını tüketmez; doğru token tek kullanımlıdır', () => {
    const service = createService();
    const entry = createEntry(service);

    assert.equal(service.consume({ ...entry, csrfToken: createOpaqueToken() }), null);
    assert.equal(service.consume(entry).challenge, entry.challenge);
    assert.equal(service.consume(entry), null);
  });

  it('süresi dolmuş challenge reddedilir ve temizlenir', () => {
    let now = 1000;
    const service = createService({ ttlMs: 300000, now: () => now });
    const entry = createEntry(service);

    now += 300000;
    assert.equal(service.consume(entry), null);
    assert.equal(service.entries.size, 0);
  });

  it('süresi dolmuş kayıtları cleanup çağrısında siler', () => {
    let now = 1000;
    const service = createService({ ttlMs: 100, now: () => now });
    createEntry(service);

    now += 101;
    service.pruneExpired();
    assert.equal(service.entries.size, 0);
  });

  it('bellek kullanımını sınırlar, ancak aynı session durumunu yenileyebilir', () => {
    const service = createService({ maxEntries: 1 });
    createEntry(service);

    assert.throws(() => service.create({
      sessionId: 'session-two',
      flowId: 'flow-two',
      challenge: createOpaqueToken(),
      csrfToken: createOpaqueToken(),
      registrationData: {},
    }));

    const replacement = createEntry(service, { challenge: createOpaqueToken() });
    assert.equal(service.entries.size, 1);
    assert.equal(service.consume(replacement).challenge, replacement.challenge);
  });
});