import { config } from '../config/env.js';

export const cookieName = 'passkey.health.sid';
export const cookieOptions = {
  httpOnly: true,
  sameSite: 'strict',
  secure: config.nodeEnv === 'production',
  path: '/',
};

// passive istek oturumu aynı kurallarla doğrular ama süresini, son etkinliğini ve cookie'sini yenilemez.
export function resolveUser(database, { passive = false } = {}) {
  const lookup = database.prepare('SELECT username, role FROM users WHERE id = ? AND webauthn_user_id = ?');
  return (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.session.closed) {
      // Oturum bırakılır, böylece express-session kapatılmış kaydı yenilemez.
      req.session = null;
      req.sessionClosed = true;
      res.clearCookie(cookieName, cookieOptions);
      return next();
    }
    const { authenticatedUserId: id, startedAt, cookie } = req.session;
    if (id === undefined) return next();

    // MemoryStore da süresi geçmiş cookie kayıtlarını okuma sırasında siler.
    const now = Date.now();
    const remaining = startedAt + config.sessionAbsoluteMs - now;
    if (Number.isSafeInteger(id) && id > 0 && Number.isSafeInteger(startedAt)
      && remaining > 0 && cookie.expires?.getTime() > now && req.sessionStore.isOpen(req.sessionID)) {
      req.user = lookup.get(id, req.session.webAuthnUserId);
      if (req.user && passive) {
        req.user.id = id;
        req.session = null;
        return next();
      }
      if (req.user) {
        cookie.maxAge = Math.min(config.sessionIdleMs, remaining);
        req.sessionStore.recordActivity(req.sessionID, now + Math.min(config.sessionIdleMs, remaining));
        return next();
      }
    }
    res.clearCookie(cookieName, cookieOptions);
    return req.session.destroy(next);
  };
}

export function requireAuth(req, res, next) {
  if (req.sessionClosed) {
    return res.status(401).json({
      success: false,
      error: { code: 'SESSION_CLOSED', message: 'Oturumunuz kapatıldı, yeniden giriş yapın.' },
    });
  }
  if (!req.user) return res.status(401).json({ success: false });
  return next();
}

export function requireRole(role) {
  return (req, res, next) => {
    if (req.user.role !== role) return res.status(403).json({ success: false });
    return next();
  };
}
