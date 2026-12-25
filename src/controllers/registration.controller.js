import { randomBytes } from 'node:crypto';

function sendError(res, error) {
  const statusCode = Number.isInteger(error?.statusCode) ? error.statusCode : 500;
  const isClientError = statusCode >= 400 && statusCode < 500;
  res.status(statusCode).json({
    success: false,
    error: {
      code: isClientError ? error.code : 'REGISTRATION_FAILED',
      message: isClientError
        ? error.message
        : 'Kayıt işlemi tamamlanamadı. Lütfen yeniden deneyin.',
    },
  });
}

function destroySession(req) {
  if (req.session) {
    req.session.destroy(() => {});
  }
}

export function createRegistrationController({ registrationService, challengeService }) {
  return {
    options: (doctor) => async (req, res) => {
      const oldSessionId = req.sessionID;
      if (oldSessionId) {
        challengeService.discard(oldSessionId);
      }

      try {
        await new Promise((resolve, reject) => {
          req.session.regenerate((error) => (error ? reject(error) : resolve()));
        });
        const flowId = randomBytes(32).toString('base64url');
        const result = await registrationService.createOptions(req.body, {
          doctor,
          sessionId: req.sessionID,
          flowId,
        });
        req.session.registrationFlowId = flowId;
        req.session.registrationCsrfToken = result.csrfToken;

        await new Promise((resolve, reject) => {
          req.session.save((error) => (error ? reject(error) : resolve()));
        });

        return res.status(200).json({
          success: true,
          options: result.options,
          flowId,
          csrfToken: result.csrfToken,
          expiresAt: result.expiresAt,
        });
      } catch (error) {
        challengeService.discard(req.sessionID);
        if (error?.statusCode === 400 || error?.statusCode === 409) {
          registrationService.recordFailedRegistration();
        }
        return sendError(res, error);
      }
    },

    verify: async (req, res) => {
      const flowId = req.body?.flowId;
      const csrfToken = req.get('x-registration-csrf');
      if (typeof flowId !== 'string'
        || flowId !== req.session?.registrationFlowId
        || typeof csrfToken !== 'string'
        || csrfToken !== req.session?.registrationCsrfToken) {
        challengeService.discard(req.sessionID);
        registrationService.recordFailedRegistration();
        destroySession(req);
        return sendError(res, {
          statusCode: 400,
          code: 'REGISTRATION_CHALLENGE_INVALID',
          message: 'Kayıt isteğinin süresi dolmuş veya artık geçerli değil. Yeniden deneyin.',
        });
      }

      try {
        const result = await registrationService.verifyRegistration({
          sessionId: req.sessionID,
          flowId,
          csrfToken,
          response: req.body?.response,
        });
        destroySession(req);
        res.clearCookie('passkey.health.sid', {
          httpOnly: true,
          sameSite: 'strict',
          secure: process.env.NODE_ENV === 'production',
          path: '/',
        });
        return res.status(201).json({ success: true, message: result.message });
      } catch (error) {
        destroySession(req);
        return sendError(res, error);
      }
    },
  };
}