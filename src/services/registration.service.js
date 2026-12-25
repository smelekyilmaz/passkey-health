import { DoctorInviteRepository } from '../database/repositories/doctorInvite.repository.js';
import { randomBytes } from 'node:crypto';
import { createRegistrationOptions, verifyRegistration, relyingParty } from '../config/webauthn.js';
import { SECURITY_EVENT_TYPES } from '../database/repositories/securityEvent.repository.js';
import { decodeWebAuthnUserId } from '../database/repositories/user.repository.js';
import { RegistrationValidationError, validateRegistrationInput } from '../utils/registrationValidation.js';
import { createOpaqueToken } from './challenge.service.js';

export class RegistrationServiceError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.name = 'RegistrationServiceError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

function invalidInvitation() {
  return new RegistrationServiceError(400, 'INVALID_INVITATION',
    'Doktor daveti geçersiz, süresi dolmuş veya kullanılmış. Yeni bir davet isteyin.');
}

export class RegistrationService {
  constructor({
    database,
    userRepository,
    passkeyRepository,
    securityEventRepository,
    challengeService,
    webauthn = {},
  }) {
    this.database = database;
    this.invites = new DoctorInviteRepository(database);
    this.userRepository = userRepository;
    this.passkeyRepository = passkeyRepository;
    this.securityEventRepository = securityEventRepository;
    this.challengeService = challengeService;
    this.webauthn = {
      createRegistrationOptions,
      verifyRegistration,
      ...webauthn,
    };
  }

  async createOptions(input, { sessionId, flowId, doctor = false }) {
    let registrationData;
    try {
      registrationData = validateRegistrationInput(input);
    } catch (error) {
      if (error instanceof RegistrationValidationError) {
        throw error;
      }
      throw new RegistrationServiceError(400, 'INVALID_REGISTRATION_INPUT', 'Kayıt bilgilerini kontrol edip yeniden deneyin.');
    }

    if (doctor) {
      const specialty = typeof input.specialty === 'string' ? input.specialty.trim() : '';
      if (!registrationData.displayName || !specialty || specialty.length > 80 || /[\u0000-\u001f\u007f]/.test(specialty)) {
        throw new RegistrationValidationError('Ad soyad ve uzmanlık alanını kontrol edin.');
      }
      const inviteDigest = this.invites.findActive(input.inviteCode);
      if (!inviteDigest) throw invalidInvitation();
      registrationData.doctor = { specialty, inviteDigest };
    }

    if (this.userRepository.findUserByUsername(registrationData.username)
      || this.userRepository.findUserByEmail(registrationData.email)) {
      throw new RegistrationServiceError(
        409,
        'REGISTRATION_UNAVAILABLE',
        'Bu kayıt bilgileriyle kayıt başlatılamadı. Bilgileri kontrol edip yeniden deneyin.',
      );
    }

    const webAuthnUserId = randomBytes(32).toString('base64url');
    let options;
    try {
      options = await this.webauthn.createRegistrationOptions({
        username: registrationData.username,
        displayName: registrationData.displayName,
        webAuthnUserId: decodeWebAuthnUserId(webAuthnUserId),
      });
    } catch {
      throw new RegistrationServiceError(503, 'REGISTRATION_UNAVAILABLE', 'Kayıt işlemi şu anda başlatılamıyor. Lütfen yeniden deneyin.');
    }

    if (options.user.id !== webAuthnUserId) {
      throw new RegistrationServiceError(500, 'REGISTRATION_UNAVAILABLE', 'Kayıt işlemi başlatılamadı. Lütfen yeniden deneyin.');
    }

    const csrfToken = createOpaqueToken();
    let expiresAt;
    try {
      expiresAt = this.challengeService.create({
        sessionId,
        flowId,
        challenge: options.challenge,
        csrfToken,
        registrationData: { ...registrationData, webAuthnUserId },
      });
    } catch {
      throw new RegistrationServiceError(503, 'REGISTRATION_UNAVAILABLE', 'Kayıt kapasitesi geçici olarak dolu. Lütfen daha sonra yeniden deneyin.');
    }

    return { options, csrfToken, expiresAt };
  }

  async verifyRegistration({ sessionId, flowId, csrfToken, response }) {
    const pending = this.challengeService.consume({ sessionId, flowId, csrfToken });
    if (!pending) {
      this.recordFailedRegistration();
      throw new RegistrationServiceError(
        400,
        'REGISTRATION_CHALLENGE_INVALID',
        'Kayıt isteğinin süresi dolmuş veya artık geçerli değil. Yeniden deneyin.',
      );
    }

    let verification;
    try {
      verification = await this.webauthn.verifyRegistration({
        response,
        expectedChallenge: pending.challenge,
      });
    } catch {
      this.recordFailedRegistration();
      throw new RegistrationServiceError(
        400,
        'REGISTRATION_VERIFICATION_FAILED',
        'Passkey doğrulanamadı. İşlemi yeniden başlatıp tekrar deneyin.',
      );
    }

    const registrationInfo = verification?.registrationInfo;
    const credential = registrationInfo?.credential;
    if (!verification?.verified || !registrationInfo || !registrationInfo.userVerified
      || !credential || typeof credential.id !== 'string'
      || !(credential.publicKey instanceof Uint8Array)
      || !Number.isSafeInteger(credential.counter) || credential.counter < 0) {
      this.recordFailedRegistration();
      throw new RegistrationServiceError(
        400,
        'REGISTRATION_VERIFICATION_FAILED',
        'Passkey doğrulanamadı. İşlemi yeniden başlatıp tekrar deneyin.',
      );
    }

    try {
      const persistVerifiedRegistration = this.database.transaction(() => {
        const { doctor } = pending.registrationData;
        if (doctor && !this.invites.consume(doctor.inviteDigest)) throw invalidInvitation();

        const user = this.userRepository.createUser({
          username: pending.registrationData.username,
          email: pending.registrationData.email,
          displayName: pending.registrationData.displayName,
          webAuthnUserId: pending.registrationData.webAuthnUserId,
        });

        if (doctor) {
          this.database.prepare("UPDATE users SET role = 'doctor', specialty = ? WHERE id = ?")
            .run(doctor.specialty, user.id);
        }

        this.passkeyRepository.createPasskey({
          userId: user.id,
          credentialId: credential.id,
          publicKey: credential.publicKey,
          counter: credential.counter,
          name: pending.registrationData.passkeyName,
          transports: credential.transports ?? null,
          deviceType: registrationInfo.credentialDeviceType,
          backedUp: registrationInfo.credentialBackedUp,
          aaguid: registrationInfo.aaguid ?? null,
        });

        this.securityEventRepository.createSecurityEvent({
          userId: user.id,
          eventType: SECURITY_EVENT_TYPES.REGISTER_SUCCESS,
          success: true,
        });
        return user.id;
      });

      persistVerifiedRegistration.immediate();
    } catch (error) {
      this.recordFailedRegistration();
      if (error instanceof RegistrationServiceError) throw error;
      if (error?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        throw new RegistrationServiceError(
          409,
          'REGISTRATION_UNAVAILABLE',
          'Bu kayıt bilgileriyle kayıt tamamlanamadı. Bilgileri kontrol edip yeniden deneyin.',
        );
      }
      throw new RegistrationServiceError(
        500,
        'REGISTRATION_PERSISTENCE_FAILED',
        'Kayıt tamamlanırken bir hata oluştu. Lütfen yeniden deneyin.',
      );
    }

    return { message: 'Passkey kaydınız başarıyla oluşturuldu.' };
  }

  recordFailedRegistration() {
    try {
      this.securityEventRepository.createSecurityEvent({
        userId: null,
        eventType: SECURITY_EVENT_TYPES.REGISTER_FAILED,
        success: false,
      });
    } catch {
      return false;
    }
    return true;
  }
}

export { relyingParty };