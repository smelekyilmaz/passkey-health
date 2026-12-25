import { createAuthenticationOptions, verifyAuthentication, relyingParty } from '../config/webauthn.js';
import { SECURITY_EVENT_TYPES } from '../database/repositories/securityEvent.repository.js';
import { decodeWebAuthnUserId } from '../database/repositories/user.repository.js';
import { createOpaqueToken } from './challenge.service.js';

export class AuthenticationServiceError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.name = 'AuthenticationServiceError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

function invalidAuthentication() {
  return new AuthenticationServiceError(
    400,
    'AUTHENTICATION_FAILED',
    'Passkey doğrulanamadı. İşlemi yeniden başlatıp tekrar deneyin.',
  );
}

export class AuthenticationService {
  constructor({
    database,
    userRepository,
    passkeyRepository,
    securityEventRepository,
    challengeService,
    webauthn = {},
  }) {
    this.database = database;
    this.userRepository = userRepository;
    this.passkeyRepository = passkeyRepository;
    this.securityEventRepository = securityEventRepository;
    this.challengeService = challengeService;
    this.webauthn = {
      createAuthenticationOptions,
      verifyAuthentication,
      ...webauthn,
    };
  }

  async createOptions({ sessionId, flowId }) {
    let options;
    try {
      options = await this.webauthn.createAuthenticationOptions();
    } catch {
      throw new AuthenticationServiceError(
        503,
        'AUTHENTICATION_UNAVAILABLE',
        'Giriş işlemi şu anda başlatılamıyor. Lütfen yeniden deneyin.',
      );
    }

    const csrfToken = createOpaqueToken();
    let expiresAt;
    try {
      expiresAt = this.challengeService.create({
        sessionId,
        flowId,
        challenge: options.challenge,
        csrfToken,
        registrationData: {},
      });
    } catch {
      throw new AuthenticationServiceError(
        503,
        'AUTHENTICATION_UNAVAILABLE',
        'Giriş kapasitesi geçici olarak dolu. Lütfen daha sonra yeniden deneyin.',
      );
    }

    return { options, csrfToken, expiresAt };
  }

  async verifyAuthentication({ sessionId, flowId, csrfToken, response }) {
    const pending = this.challengeService.consume({ sessionId, flowId, csrfToken });
    if (!pending) {
      this.recordFailedAuthentication();
      throw new AuthenticationServiceError(
        400,
        'AUTHENTICATION_CHALLENGE_INVALID',
        'Giriş isteğinin süresi dolmuş veya artık geçerli değil. Yeniden deneyin.',
      );
    }

    const credentialId = response?.id;
    if (typeof credentialId !== 'string') {
      this.recordFailedAuthentication();
      throw invalidAuthentication();
    }

    let credential;
    try {
      credential = this.passkeyRepository.findPasskeyByCredentialId(credentialId);
    } catch {
      this.recordFailedAuthentication();
      throw invalidAuthentication();
    }
    if (!credential) {
      this.recordFailedAuthentication();
      throw invalidAuthentication();
    }

    const userHandle = response?.response?.userHandle;
    let user;
    try {
      decodeWebAuthnUserId(userHandle);
      user = this.userRepository.findUserByWebAuthnUserId(userHandle);
    } catch {
      this.recordFailedAuthentication(credential.userId);
      throw invalidAuthentication();
    }

    if (!user || user.id !== credential.userId) {
      this.recordFailedAuthentication(credential.userId);
      throw invalidAuthentication();
    }

    let verification;
    try {
      verification = await this.webauthn.verifyAuthentication({
        response,
        expectedChallenge: pending.challenge,
        credential: {
          id: credential.credentialId,
          publicKey: credential.publicKey,
          counter: credential.counter,
          transports: credential.transports ?? undefined,
        },
      });
    } catch {
      this.recordFailedAuthentication(credential.userId);
      throw invalidAuthentication();
    }

    const authenticationInfo = verification?.authenticationInfo;
    const newCounter = authenticationInfo?.newCounter;
    const validCounter = Number.isSafeInteger(newCounter)
      && newCounter >= 0
      && (newCounter > credential.counter
        || (newCounter === 0 && credential.counter === 0));

    if (!verification?.verified
      || !authenticationInfo?.userVerified
      || !validCounter) {
      this.recordFailedAuthentication(credential.userId);
      throw invalidAuthentication();
    }

    try {
      const persistAuthentication = this.database.transaction(() => {
        const current = this.passkeyRepository.findPasskeyByCredentialId(credential.credentialId);
        if (current?.userId !== user.id || current.id !== credential.id
          || current.counter !== credential.counter || !Buffer.from(current.publicKey).equals(credential.publicKey)) {
          throw invalidAuthentication();
        }
        const passkeyUpdated = this.passkeyRepository.updatePasskeyUsage(credential.id, {
          counter: newCounter,
          lastUsedAt: Date.now(),
          deviceType: authenticationInfo.credentialDeviceType ?? null,
          backedUp: authenticationInfo.credentialBackedUp ?? null,
        });
        const loginUpdated = this.userRepository.updateLastLogin(user.id);
        if (!passkeyUpdated || !loginUpdated) {
          throw new Error('Authentication persistence failed.');
        }
        this.securityEventRepository.createSecurityEvent({
          userId: user.id,
          eventType: SECURITY_EVENT_TYPES.LOGIN_SUCCESS,
          success: true,
        });
      });
      persistAuthentication.immediate();
    } catch {
      this.recordFailedAuthentication(credential.userId);
      throw new AuthenticationServiceError(
        500,
        'AUTHENTICATION_PERSISTENCE_FAILED',
        'Giriş tamamlanırken bir hata oluştu. Lütfen yeniden deneyin.',
      );
    }

    return { userId: user.id, webAuthnUserId: user.webAuthnUserId, credentialId: credential.credentialId };
  }

  // Doğrulama ile oturumun açılması arasında anahtar kaldırılmışsa oturum açılmaz.
  assertPasskeyExists({ credentialId, userId }) {
    if (this.passkeyRepository.findPasskeyByCredentialId(credentialId)?.userId !== userId) throw invalidAuthentication();
  }

  recordFailedAuthentication(userId = null) {
    try {
      this.securityEventRepository.createSecurityEvent({
        userId,
        eventType: SECURITY_EVENT_TYPES.LOGIN_FAILED,
        success: false,
      });
    } catch {
      return false;
    }
    return true;
  }
}

export { relyingParty };
