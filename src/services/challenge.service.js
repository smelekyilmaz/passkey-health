import { randomBytes, timingSafeEqual } from 'node:crypto';

function safeTokenMatches(expected, actual) {
  if (typeof expected !== 'string' || typeof actual !== 'string'
    || !/^[A-Za-z0-9_-]+$/.test(actual)) {
    return false;
  }
  const expectedBytes = Buffer.from(expected, 'base64url');
  const actualBytes = Buffer.from(actual, 'base64url');
  return expectedBytes.length === actualBytes.length
    && timingSafeEqual(expectedBytes, actualBytes);
}

export class ChallengeService {
  constructor({ ttlMs = 5 * 60 * 1000, maxEntries = 1000, now = Date.now } = {}) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
    this.now = now;
    this.entries = new Map();
    this.cleanupTimer = setInterval(() => this.pruneExpired(), 60 * 1000);
    this.cleanupTimer.unref();
  }

  create({ sessionId, flowId, challenge, csrfToken, registrationData }) {
    if ([sessionId, flowId, challenge, csrfToken].some((value) => typeof value !== 'string' || !value)) {
      throw new TypeError('Geçici kayıt durumu eksik.');
    }

    this.pruneExpired();
    if (!this.entries.has(sessionId) && this.entries.size >= this.maxEntries) {
      throw new Error('Geçici kayıt kapasitesi dolu.');
    }

    const expiresAt = this.now() + this.ttlMs;
    this.entries.set(sessionId, {
      sessionId,
      flowId,
      challenge,
      csrfToken,
      registrationData: { ...registrationData },
      expiresAt,
    });
    return expiresAt;
  }

  consume({ sessionId, flowId, csrfToken }) {
    const entry = this.entries.get(sessionId);
    if (!entry) {
      return null;
    }
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(sessionId);
      return null;
    }
    if (entry.flowId !== flowId || !safeTokenMatches(entry.csrfToken, csrfToken)) {
      return null;
    }

    this.entries.delete(sessionId);
    return {
      challenge: entry.challenge,
      registrationData: { ...entry.registrationData },
      expiresAt: entry.expiresAt,
    };
  }

  discard(sessionId) {
    return this.entries.delete(sessionId);
  }

  pruneExpired() {
    const now = this.now();
    for (const [sessionId, entry] of this.entries) {
      if (entry.expiresAt <= now) {
        this.entries.delete(sessionId);
      }
    }
  }

  close() {
    clearInterval(this.cleanupTimer);
    this.entries.clear();
  }
}

export function createOpaqueToken() {
  return randomBytes(32).toString('base64url');
}