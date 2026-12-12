import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { closeDatabase, openDatabase } from '../src/database/connection.js';
import { applyMigrations } from '../src/database/migrate.js';
import { LastPasskeyRemovalError, PasskeyRepository } from '../src/database/repositories/passkey.repository.js';
import { UserRepository } from '../src/database/repositories/user.repository.js';

describe('PasskeyRepository', () => {
  let database;
  let users;
  let passkeys;
  let firstUser;
  let secondUser;

  beforeEach(() => {
    database = openDatabase({ databasePath: ':memory:' });
    applyMigrations(database);
    users = new UserRepository(database);
    passkeys = new PasskeyRepository(database);
    firstUser = users.createUser({ username: 'first', email: 'first@example.test' });
    secondUser = users.createUser({ username: 'second', email: 'second@example.test' });
  });

  afterEach(() => closeDatabase(database));

  function addPasskey(userId, credentialId, overrides = {}) {
    return passkeys.createPasskey({
      userId,
      credentialId,
      publicKey: new Uint8Array([0, 1, 2, 127, 128, 255]),
      name: '  Klinik Mac  ',
      ...overrides,
    });
  }

  it('Passkey kaydeder, BLOB public key kayıpsız Uint8Array olarak okur ve güvenli özet üretir', () => {
    const expectedPublicKey = new Uint8Array([0, 1, 2, 127, 128, 255]);
    const credential = addPasskey(firstUser.id, 'credential_A', {
      publicKey: expectedPublicKey,
      transports: ['internal', 'hybrid'],
      deviceType: 'multiDevice',
      backedUp: false,
      aaguid: 'verified-aaguid',
    });

    assert.deepEqual(credential.publicKey, expectedPublicKey);
    assert.ok(credential.publicKey instanceof Uint8Array);
    assert.deepEqual(credential.transports, ['internal', 'hybrid']);
    assert.equal(credential.backedUp, false);
    assert.equal(credential.deviceType, 'multiDevice');

    const [summary] = passkeys.findPasskeysByUserId(firstUser.id);
    assert.equal(summary.name, 'Klinik Mac');
    assert.equal(summary.backedUp, false);
    assert.equal('publicKey' in summary, false);
    assert.equal('credentialId' in summary, false);
    assert.equal('transports' in summary, false);
    assert.equal('aaguid' in summary, false);
  });

  it('aynı kullanıcıya birden fazla credential ekler ve bilinmeyen alanları null tutar', () => {
    const first = addPasskey(firstUser.id, 'credential_1', { backedUp: undefined });
    const second = addPasskey(firstUser.id, 'credential_2', { deviceType: undefined });

    assert.notEqual(first.id, second.id);
    assert.equal(passkeys.countPasskeysByUserId(firstUser.id), 2);
    assert.equal(first.counter, 0);
    assert.equal(first.backedUp, null);
    assert.equal(second.deviceType, null);
    assert.equal(second.transports, null);
  });

  it('aynı credential ID ve olmayan kullanıcıya ait credential eklenmesini reddeder', () => {
    addPasskey(firstUser.id, 'duplicate_credential');

    assert.throws(() => addPasskey(secondUser.id, 'duplicate_credential'));
    assert.throws(() => addPasskey(999, 'orphan_credential'));
  });

  it('sıfır counter kabul eder ve negatif counter değerini reddeder', () => {
    assert.equal(addPasskey(firstUser.id, 'zero_counter', { counter: 0 }).counter, 0);
    assert.throws(() => addPasskey(firstUser.id, 'negative_counter', { counter: -1 }));
  });

  it('transports ve credential alanları yazılırken doğrulanır', () => {
    assert.throws(() => addPasskey(firstUser.id, 'bad_transports', { transports: 'internal' }));
    assert.throws(() => addPasskey(firstUser.id, 'bad_transport_item', { transports: [''] }));
    assert.throws(() => addPasskey(firstUser.id, 'bad_device_type', { deviceType: 'physicalDevice' }));
    assert.throws(() => addPasskey(firstUser.id, 'bad_backed_up', { backedUp: 1 }));
    assert.throws(() => addPasskey(firstUser.id, 'bad_key', { publicKey: Buffer.alloc(0) }));
  });

  it('Passkey adını yalnızca sahip kullanıcı için değiştirir', () => {
    const credential = addPasskey(firstUser.id, 'rename_credential');

    assert.equal(passkeys.renamePasskey(credential.id, secondUser.id, 'Yetkisiz ad'), false);
    assert.equal(passkeys.renamePasskey(credential.id, firstUser.id, '  Yeni ad  '), true);
    assert.equal(passkeys.findPasskeysByUserId(firstUser.id)[0].name, 'Yeni ad');
    assert.throws(() => passkeys.renamePasskey(credential.id, firstUser.id, '  '));
  });

  it('kullanım güncellemesi counter, son kullanım ve doğrulanmış backup bilgisini yazar', () => {
    const credential = addPasskey(firstUser.id, 'usage_credential');
    const timestamp = Date.now();

    assert.equal(passkeys.updatePasskeyUsage(credential.id, {
      counter: 0,
      lastUsedAt: timestamp,
      deviceType: 'singleDevice',
      backedUp: true,
    }), true);
    const updatedCredential = passkeys.findPasskeyByCredentialId('usage_credential');
    assert.equal(updatedCredential.counter, 0);
    assert.equal(updatedCredential.backedUp, true);
    assert.equal(updatedCredential.deviceType, 'singleDevice');
    assert.equal(passkeys.findPasskeysByUserId(firstUser.id)[0].lastUsedAt, timestamp);
    assert.equal(passkeys.updatePasskeyUsage(999, { counter: 1 }), false);
    assert.throws(() => passkeys.updatePasskeyUsage(credential.id, { counter: -1 }));
  });

  it('başka kullanıcının Passkey kaydını silemez ve son kaydı transaction içinde korur', () => {
    const firstCredential = addPasskey(firstUser.id, 'remove_first');
    const secondCredential = addPasskey(firstUser.id, 'remove_second');
    const otherCredential = addPasskey(secondUser.id, 'other_users_credential');

    assert.equal(passkeys.removePasskey(otherCredential.id, firstUser.id), false);
    assert.equal(passkeys.countPasskeysByUserId(secondUser.id), 1);
    assert.equal(passkeys.removePasskey(firstCredential.id, firstUser.id), true);
    assert.equal(passkeys.countPasskeysByUserId(firstUser.id), 1);
    assert.throws(
      () => passkeys.removePasskey(secondCredential.id, firstUser.id),
      LastPasskeyRemovalError,
    );
    assert.equal(passkeys.countPasskeysByUserId(firstUser.id), 1);
  });
});