import { config } from '../config/env.js';
import { randomBytes } from 'node:crypto';

function sendError(res, error) {
  const statusCode = Number.isInteger(error?.statusCode) ? error.statusCode : 500;
  const isClientError = statusCode >= 400 && statusCode < 500;
  res.status(statusCode).json({
    success: false,
    error: {
      code: isClientError ? error.code : 'AUTHENTICATION_FAILED',
      message: isClientError
        ? error.message
        : 'Giriş işlemi tamamlanamadı. Lütfen yeniden deneyin.',
    },
  });
}

function destroySession(req) {
  if (req.session) {
    req.session.destroy(() => {});
  }
}

function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((error) => (error ? reject(error) : resolve()));
  });
}

function saveSession(req) {
  return new Promise((resolve, reject) => {
    req.session.save((error) => (error ? reject(error) : resolve()));
  });
}

export function createAuthenticationController({ authenticationService, challengeService }) {
  return {
    options: async (req, res) => {
      const oldSessionId = req.sessionID;
      if (oldSessionId) {
        challengeService.discard(oldSessionId);
      }

      try {
        await regenerateSession(req);
        const flowId = randomBytes(32).toString('base64url');
        const result = await authenticationService.createOptions({
          sessionId: req.sessionID,
          flowId,
        });
        req.session.authenticationFlowId = flowId;
        req.session.authenticationCsrfToken = result.csrfToken;
        await saveSession(req);

        return res.status(200).json({
          success: true,
          options: result.options,
          flowId,
          csrfToken: result.csrfToken,
          expiresAt: result.expiresAt,
        });
      } catch (error) {
        challengeService.discard(req.sessionID);
        return sendError(res, error);
      }
    },

    verify: async (req, res) => {
      const flowId = req.body?.flowId;
      const csrfToken = req.get('x-authentication-csrf');
      if (typeof flowId !== 'string'
        || flowId !== req.session?.authenticationFlowId
        || typeof csrfToken !== 'string'
        || csrfToken !== req.session?.authenticationCsrfToken) {
        challengeService.discard(req.sessionID);
        authenticationService.recordFailedAuthentication();
        destroySession(req);
        return sendError(res, {
          statusCode: 400,
          code: 'AUTHENTICATION_CHALLENGE_INVALID',
          message: 'Giriş isteğinin süresi dolmuş veya artık geçerli değil. Yeniden deneyin.',
        });
      }

      try {
        const result = await authenticationService.verifyAuthentication({
          sessionId: req.sessionID,
          flowId,
          csrfToken,
          response: req.body?.response,
        });
        await regenerateSession(req);
        authenticationService.assertPasskeyExists(result);
        req.sessionStore.add(req.sessionID, {
          userId: result.userId, credentialId: result.credentialId, userAgent: req.get('user-agent'),
        });
        req.session.authenticatedUserId = result.userId;
        req.session.webAuthnUserId = result.webAuthnUserId;
        req.session.startedAt = Date.now();
        req.session.logoutToken = randomBytes(32).toString('base64url');
        req.session.cookie.maxAge = config.sessionIdleMs;
        await saveSession(req);
        return res.status(200).json({ success: true });
      } catch (error) {
        destroySession(req);
        return sendError(res, error);
      }
    },
  };
}
