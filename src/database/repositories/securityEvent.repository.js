const SUCCESSFUL_EVENT_TYPES = new Set([
  'REGISTER_SUCCESS',
  'LOGIN_SUCCESS',
  'PASSKEY_ADDED',
  'PASSKEY_RENAMED',
  'PASSKEY_REMOVED',
  'LOGOUT',
  'SESSION_CLOSED',
  'OTHER_SESSIONS_CLOSED',
  'PASSKEY_SESSIONS_CLOSED',
  'PROFILE_UPDATED',
]);

// Hesap sahibine uygulama içi bildirim olarak da gösterilen olaylar.
const NOTIFIED_EVENT_TYPES = new Set(['LOGIN_SUCCESS', 'PASSKEY_ADDED']);

const FAILED_EVENT_TYPES = new Set(['REGISTER_FAILED', 'LOGIN_FAILED', 'PASSKEY_FAILED']);

export const SECURITY_EVENT_TYPES = Object.freeze({
  REGISTER_SUCCESS: 'REGISTER_SUCCESS',
  REGISTER_FAILED: 'REGISTER_FAILED',
  LOGIN_SUCCESS: 'LOGIN_SUCCESS',
  PASSKEY_FAILED: 'PASSKEY_FAILED',
  LOGIN_FAILED: 'LOGIN_FAILED',
  PASSKEY_ADDED: 'PASSKEY_ADDED',
  PASSKEY_RENAMED: 'PASSKEY_RENAMED',
  PASSKEY_REMOVED: 'PASSKEY_REMOVED',
  LOGOUT: 'LOGOUT',
  SESSION_CLOSED: 'SESSION_CLOSED',
  OTHER_SESSIONS_CLOSED: 'OTHER_SESSIONS_CLOSED',
  PASSKEY_SESSIONS_CLOSED: 'PASSKEY_SESSIONS_CLOSED',
  PROFILE_UPDATED: 'PROFILE_UPDATED',
});

function assertOptionalUserId(userId) {
  if (userId !== null && (!Number.isSafeInteger(userId) || userId < 1)) {
    throw new TypeError('Kullanıcı kimliği pozitif bir tam sayı veya null olmalıdır.');
  }
}

function assertTimestamp(timestamp) {
  if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
    throw new TypeError('Zaman değeri UTC Unix milisaniye tam sayısı olmalıdır.');
  }
}

function mapSecurityEvent(row) {
  return {
    id: row.id,
    userId: row.userId,
    eventType: row.eventType,
    success: row.success === 1,
    createdAt: row.createdAt,
  };
}

export class SecurityEventRepository {
  constructor(database) {
    this.insertEvent = database.prepare(`
      INSERT INTO security_events (user_id, event_type, success, created_at)
      VALUES (@userId, @eventType, @success, @createdAt)
    `);
    this.insertNotification = database.prepare('INSERT INTO notifications (user_id, security_event_id) VALUES (?, ?)');
    this.findById = database.prepare(`
      SELECT id, user_id AS userId, event_type AS eventType,
        success, created_at AS createdAt
      FROM security_events WHERE id = ?
    `);
    this.findByUserId = database.prepare(`
      SELECT id, user_id AS userId, event_type AS eventType,
        success, created_at AS createdAt
      FROM security_events
      WHERE user_id = ?
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `);
  }

  createSecurityEvent({ userId = null, eventType, success, createdAt = Date.now() }) {
    assertOptionalUserId(userId);
    assertTimestamp(createdAt);

    const expectedSuccess = SUCCESSFUL_EVENT_TYPES.has(eventType)
      ? true
      : FAILED_EVENT_TYPES.has(eventType)
        ? false
        : undefined;
    if (expectedSuccess === undefined || success !== expectedSuccess) {
      throw new TypeError('Güvenlik olay türü ile success değeri uyumlu olmalıdır.');
    }

    const result = this.insertEvent.run({
      userId,
      eventType,
      success: success ? 1 : 0,
      createdAt,
    });
    // Olay ile bildirimi, çağıranın transaction'ı içinde birlikte yazılır.
    if (userId !== null && NOTIFIED_EVENT_TYPES.has(eventType)) this.insertNotification.run(userId, result.lastInsertRowid);
    return mapSecurityEvent(this.findById.get(Number(result.lastInsertRowid)));
  }

  findSecurityEventsByUserId(userId, { limit = 50 } = {}) {
    assertOptionalUserId(userId);
    if (userId === null) {
      throw new TypeError('Güvenlik olaylarını listelemek için kullanıcı kimliği gerekir.');
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new RangeError('Güvenlik olayı sorgu limiti 1 ile 100 arasında olmalıdır.');
    }
    return this.findByUserId.all(userId, limit).map(mapSecurityEvent);
  }
}