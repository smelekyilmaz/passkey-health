import session from 'express-session';
import { config } from '../config/env.js';
import { cookieOptions } from '../middleware/authorization.js';
import { createOpaqueToken } from './challenge.service.js';

const browsers = [
  [/Edg(?:A|iOS)?\//, 'Edge'], [/OPR\//, 'Opera'], [/SamsungBrowser\//, 'Samsung Internet'],
  [/(?:Firefox|FxiOS)\//, 'Firefox'], [/(?:Chrome|CriOS)\//, 'Chrome'], [/Safari\//, 'Safari'],
];
const systems = [
  [/iPhone|iPad|iPod/, 'iOS'], [/Android/, 'Android'], [/Windows/, 'Windows'],
  [/CrOS/, 'ChromeOS'], [/Mac OS X/, 'macOS'], [/Linux/, 'Linux'],
];

// User-Agent değiştirilebilir, bu yüzden sonuç yalnızca tahmindir. Ham değer saklanmaz.
export function describeClient(userAgent = '') {
  const find = (list) => list.find(([pattern]) => pattern.test(userAgent))?.[1] ?? null;
  return { browser: find(browsers), os: find(systems) };
}

// Açık oturumların tek kaynağı. Kaydı olmayan oturum, cookie'si geçerli olsa da kabul edilmez.
export class SessionStore extends session.MemoryStore {
  constructor() {
    super();
    this.open = new Map();
    this.cleanupTimer = setInterval(() => this.pruneExpired(), 60 * 1000);
    this.cleanupTimer.unref();
  }

  add(sessionId, { userId, credentialId, userAgent }) {
    const now = Date.now();
    this.open.set(sessionId, {
      publicId: createOpaqueToken(), userId, credentialId, ...describeClient(userAgent),
      startedAt: now, lastActiveAt: now, expiresAt: now + config.sessionIdleMs,
    });
  }

  isOpen(sessionId) {
    return this.open.get(sessionId)?.expiresAt > Date.now();
  }

  recordActivity(sessionId, expiresAt) {
    Object.assign(this.open.get(sessionId), { lastActiveAt: Date.now(), expiresAt });
  }

  // Çıkış, süre dolması ve girişteki oturum yenilemesi buradan geçer.
  destroy(sessionId, callback) {
    this.open.delete(sessionId);
    super.destroy(sessionId, callback);
  }

  findOthers(sessionId, userId, matches = () => true) {
    return [...this.open].filter(([id, entry]) => id !== sessionId && entry.userId === userId
      && entry.expiresAt > Date.now() && matches(entry));
  }

  list(sessionId, userId) {
    const summary = ({ publicId, browser, os, startedAt, lastActiveAt }, current) => ({
      id: publicId, browser, os, startedAt, lastActiveAt, current,
    });
    const others = this.findOthers(sessionId, userId).map(([, entry]) => summary(entry, false));
    others.sort((a, b) => b.lastActiveAt - a.lastActiveAt);
    return [summary(this.open.get(sessionId), true), ...others];
  }

  // Kullanıcı verisi hemen silinir. Kalan işaret, tarayıcıya kapanma nedenini bildirmek içindir
  // ve oturumun eski bitiş zamanında temizlenir.
  close(sessionId) {
    const { expiresAt } = this.open.get(sessionId);
    this.open.delete(sessionId);
    this.set(sessionId, {
      cookie: { ...cookieOptions, originalMaxAge: expiresAt - Date.now(), expires: new Date(expiresAt) }, closed: true,
    });
  }

  closeOthers(sessionId, userId, matches) {
    const others = this.findOthers(sessionId, userId, matches);
    for (const [id] of others) this.close(id);
    return others.length;
  }

  // Kaldırmayı yapan oturum, onayı veren anahtara bağlanır.
  rebind(sessionId, removedId, signerId) {
    const entry = this.open.get(sessionId);
    if (entry.credentialId === removedId) entry.credentialId = signerId === removedId ? null : signerId;
  }

  pruneExpired() {
    const now = Date.now();
    for (const [id, entry] of this.open) {
      if (entry.expiresAt <= now) this.open.delete(id);
    }
    // MemoryStore, süresi dolan kayıtları okurken siler.
    this.all();
  }

  stop() {
    clearInterval(this.cleanupTimer);
  }
}
