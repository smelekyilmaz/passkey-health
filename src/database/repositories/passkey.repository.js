const DEVICE_TYPES = new Set(['singleDevice', 'multiDevice']);
const TRANSPORT_TOKEN_PATTERN = /^[a-z0-9-]{1,32}$/;

function assertPositiveId(value, label) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new TypeError(`${label} pozitif bir tam sayı olmalıdır.`);
  }
}

function assertTimestamp(value) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError('Zaman değeri UTC Unix milisaniye tam sayısı olmalıdır.');
  }
}

function normalizeCredentialId(credentialId) {
  if (typeof credentialId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(credentialId)) {
    throw new TypeError('Credential ID Base64URL biçiminde olmalıdır.');
  }
  return credentialId;
}

function normalizePublicKey(publicKey) {
  if (!(publicKey instanceof Uint8Array) || publicKey.byteLength === 0) {
    throw new TypeError('Public key boş olmayan Uint8Array veya Buffer olmalıdır.');
  }
  return Buffer.from(publicKey);
}

function normalizeCounter(counter) {
  if (!Number.isSafeInteger(counter) || counter < 0) {
    throw new TypeError('Counter negatif olmayan bir tam sayı olmalıdır.');
  }
  return counter;
}

function normalizeName(name) {
  if (typeof name !== 'string' || name.trim().length === 0) {
    throw new TypeError('Passkey adı boş olmayan bir metin olmalıdır.');
  }
  return name.trim();
}

function normalizeTransports(transports) {
  if (transports === null || transports === undefined) {
    return null;
  }
  if (!Array.isArray(transports)
    || transports.some((transport) => typeof transport !== 'string'
      || !TRANSPORT_TOKEN_PATTERN.test(transport))) {
    throw new TypeError('Transports, geçerli metin değerlerinden oluşan bir dizi olmalıdır.');
  }
  return JSON.stringify(transports);
}

function readTransports(transportsJson) {
  if (transportsJson === null) {
    return null;
  }

  let transports;
  try {
    transports = JSON.parse(transportsJson);
  } catch {
    throw new Error('Veritabanındaki Passkey transports değeri geçersiz JSON içeriyor.');
  }

  if (!Array.isArray(transports)
    || transports.some((transport) => typeof transport !== 'string'
      || !TRANSPORT_TOKEN_PATTERN.test(transport))) {
    throw new Error('Veritabanındaki Passkey transports değeri geçersiz.');
  }
  return transports;
}

function normalizeDeviceType(deviceType) {
  if (deviceType === null || deviceType === undefined) {
    return null;
  }
  if (!DEVICE_TYPES.has(deviceType)) {
    throw new TypeError('deviceType SimpleWebAuthn credentialDeviceType değerlerinden biri olmalıdır.');
  }
  return deviceType;
}

function normalizeBackedUp(backedUp) {
  if (backedUp === null || backedUp === undefined) {
    return null;
  }
  if (typeof backedUp !== 'boolean') {
    throw new TypeError('backedUp boolean veya bilinmiyorsa null olmalıdır.');
  }
  return backedUp ? 1 : 0;
}

function normalizeAaguid(aaguid) {
  if (aaguid === null || aaguid === undefined) {
    return null;
  }
  if (typeof aaguid !== 'string' || aaguid.trim().length === 0) {
    throw new TypeError('aaguid metin veya null olmalıdır.');
  }
  return aaguid;
}

function fromDatabaseBoolean(value) {
  if (value === null) {
    return null;
  }
  if (value === 0) {
    return false;
  }
  if (value === 1) {
    return true;
  }
  throw new Error('Veritabanında geçersiz boolean değeri bulundu.');
}

function mapCredential(row) {
  if (!row) {
    return null;
  }
  return {
    id: row.id,
    userId: row.userId,
    credentialId: row.credentialId,
    publicKey: new Uint8Array(row.publicKey),
    counter: row.counter,
    transports: readTransports(row.transports),
    deviceType: row.deviceType,
    backedUp: fromDatabaseBoolean(row.backedUp),
    aaguid: row.aaguid,
    lastUsedAt: row.lastUsedAt,
  };
}

function mapPasskeySummary(row) {
  return {
    id: row.id,
    name: row.name,
    deviceType: row.deviceType,
    backedUp: fromDatabaseBoolean(row.backedUp),
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
  };
}

export class LastPasskeyRemovalError extends Error {
  constructor() {
    super('Kullanıcının son Passkey kaydı kaldırılamaz.');
    this.name = 'LastPasskeyRemovalError';
    this.code = 'LAST_PASSKEY';
  }
}

export class PasskeyRepository {
  constructor(database) {
    this.database = database;
    this.insertPasskey = database.prepare(`
      INSERT INTO passkeys (
        user_id, credential_id, public_key, counter, name, transports,
        device_type, backed_up, aaguid, created_at, updated_at
      ) VALUES (
        @userId, @credentialId, @publicKey, @counter, @name, @transports,
        @deviceType, @backedUp, @aaguid, @createdAt, @updatedAt
      )
    `);
    this.findByCredentialId = database.prepare(`
      SELECT id, user_id AS userId, credential_id AS credentialId,
        public_key AS publicKey, counter, transports,
        device_type AS deviceType, backed_up AS backedUp, aaguid,
        last_used_at AS lastUsedAt
      FROM passkeys WHERE credential_id = ?
    `);
    this.findSummariesByUserId = database.prepare(`
      SELECT id, name, device_type AS deviceType, backed_up AS backedUp,
        created_at AS createdAt, last_used_at AS lastUsedAt
      FROM passkeys WHERE user_id = ? ORDER BY created_at DESC, id DESC
    `);
    this.credentialIds = database.prepare(
      'SELECT credential_id AS id FROM passkeys WHERE user_id = ?',
    );
    this.countByUserId = database.prepare('SELECT COUNT(*) AS count FROM passkeys WHERE user_id = ?');
    this.renameOwnedPasskey = database.prepare(`
      UPDATE passkeys SET name = ?, updated_at = ? WHERE id = ? AND user_id = ?
    `);
    this.updateUsage = database.prepare(`
      UPDATE passkeys
      SET counter = ?, last_used_at = ?, updated_at = ?,
          device_type = COALESCE(?, device_type), backed_up = COALESCE(?, backed_up)
      WHERE id = ?
    `);
    this.findOwnedPasskey = database.prepare('SELECT credential_id AS credentialId FROM passkeys WHERE id = ? AND user_id = ?');
    this.deleteOwnedPasskey = database.prepare('DELETE FROM passkeys WHERE id = ? AND user_id = ?');
    this.removePasskeyTransaction = database.transaction((passkeyId, userId) => {
      if (!this.findOwnedPasskey.get(passkeyId, userId)) {
        return false;
      }
      if (this.countByUserId.get(userId).count <= 1) {
        throw new LastPasskeyRemovalError();
      }
      return this.deleteOwnedPasskey.run(passkeyId, userId).changes > 0;
    });
  }

  createPasskey({
    userId,
    credentialId,
    publicKey,
    counter = 0,
    name,
    transports = null,
    deviceType = null,
    backedUp = null,
    aaguid = null,
  }) {
    assertPositiveId(userId, 'Kullanıcı kimliği');
    const now = Date.now();
    const normalizedCounter = normalizeCounter(counter);
    this.insertPasskey.run({
      userId,
      credentialId: normalizeCredentialId(credentialId),
      publicKey: normalizePublicKey(publicKey),
      counter: normalizedCounter,
      name: normalizeName(name),
      transports: normalizeTransports(transports),
      deviceType: normalizeDeviceType(deviceType),
      backedUp: normalizeBackedUp(backedUp),
      aaguid: normalizeAaguid(aaguid),
      createdAt: now,
      updatedAt: now,
    });
    return this.findPasskeyByCredentialId(credentialId);
  }

  findPasskeyByCredentialId(credentialId) {
    return mapCredential(this.findByCredentialId.get(normalizeCredentialId(credentialId)));
  }

  findPasskeysByUserId(userId) {
    assertPositiveId(userId, 'Kullanıcı kimliği');
    return this.findSummariesByUserId.all(userId).map(mapPasskeySummary);
  }

  countPasskeysByUserId(userId) {
    assertPositiveId(userId, 'Kullanıcı kimliği');
    return this.countByUserId.get(userId).count;
  }

  updatePasskeyUsage(passkeyId, { counter, lastUsedAt = Date.now(), deviceType = null, backedUp = null }) {
    assertPositiveId(passkeyId, 'Passkey kimliği');
    assertTimestamp(lastUsedAt);
    const normalizedCounter = normalizeCounter(counter);
    const normalizedDeviceType = normalizeDeviceType(deviceType);
    const normalizedBackedUp = normalizeBackedUp(backedUp);
    return this.updateUsage.run(
      normalizedCounter,
      lastUsedAt,
      Date.now(),
      normalizedDeviceType,
      normalizedBackedUp,
      passkeyId,
    ).changes > 0;
  }

  renamePasskey(passkeyId, userId, name) {
    assertPositiveId(passkeyId, 'Passkey kimliği');
    assertPositiveId(userId, 'Kullanıcı kimliği');
    return this.renameOwnedPasskey.run(normalizeName(name), Date.now(), passkeyId, userId).changes > 0;
  }

  removePasskey(passkeyId, userId) {
    assertPositiveId(passkeyId, 'Passkey kimliği');
    assertPositiveId(userId, 'Kullanıcı kimliği');
    return this.removePasskeyTransaction.immediate(passkeyId, userId);
  }
}