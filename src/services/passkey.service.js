import * as webauthn from '../config/webauthn.js';
import { decodeWebAuthnUserId } from '../database/repositories/user.repository.js';
import { PasskeyRepository } from '../database/repositories/passkey.repository.js';
import { SecurityEventRepository } from '../database/repositories/securityEvent.repository.js';
import { createOpaqueToken } from './challenge.service.js';

export class ManagementError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function authorize(condition) {
  if (!condition) throw new ManagementError(403, 'İşlem onaylanamadı. Yeniden doğrulayın.');
}

function validName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || name.length > 80 || /[\p{Cc}\p{Cf}]/u.test(name)) {
    throw new ManagementError(400, '1–80 karakterlik geçerli bir ad girin.');
  }
  return name;
}

function owned(value) {
  if (!value) throw new ManagementError(404, 'Geçiş anahtarı bulunamadı.');
  return value;
}

async function verify(verifier, input) {
  try {
    const result = await verifier(input);
    if (result?.verified) return result;
  } catch {
    // Doğrulayıcının teknik ayrıntılarını istemciye aktarma.
  }
  throw new ManagementError(400, 'Geçiş anahtarı doğrulanamadı.');
}

export class PasskeyService {
  constructor(database, challenges, verifier = webauthn) {
    this.database = database;
    this.keys = new PasskeyRepository(database);
    this.events = new SecurityEventRepository(database);
    this.challenges = challenges;
    this.verifier = verifier;
  }

  record(userId, eventType) {
    this.events.createSecurityEvent({ userId, eventType, success: eventType !== 'PASSKEY_FAILED' });
  }

  change(userId, eventType, write) {
    this.database.transaction(() => {
      write();
      this.record(userId, eventType);
    }).immediate();
  }

  // Oturum başına yalnızca en son adım geçerlidir.
  issue(ctx, step, data, challenge = createOpaqueToken()) {
    const token = createOpaqueToken();
    const deadline = Date.now() + (step === 'grant' ? 60000 : 120000);
    this.challenges.create({
      sessionId: ctx.sessionId, csrfToken: ctx.csrfToken, challenge, flowId: token,
      registrationData: { ...data, step, userId: ctx.userId, deadline },
    });
    return token;
  }

  consume(ctx, step, token) {
    const pending = this.challenges.consume({ sessionId: ctx.sessionId, csrfToken: ctx.csrfToken, flowId: token });
    const data = pending?.registrationData;
    authorize(data?.step === step && data.userId === ctx.userId && data.deadline > Date.now());
    return { ...data, expectedChallenge: pending.challenge };
  }

  async begin(ctx, { action, id, name }) {
    const target = { action };
    if (action === 'remove') {
      authorize(Number.isSafeInteger(id) && id > 0);
      target.id = id;
      target.credentialId = owned(this.keys.findOwnedPasskey.get(id, ctx.userId)).credentialId;
    } else {
      authorize(action === 'add');
      target.name = validName(name);
    }
    const options = await webauthn.createAuthenticationOptions();
    return { options, token: this.issue(ctx, 'reauth', target, options.challenge) };
  }

  async confirm(ctx, { token, response }) {
    const target = this.consume(ctx, 'reauth', token);
    authorize(typeof response?.id === 'string' && /^[\w-]+$/.test(response.id)
      && response.response?.userHandle === ctx.handle);
    const key = this.keys.findPasskeyByCredentialId(response.id);
    authorize(key?.userId === ctx.userId);
    const { authenticationInfo: info } = await verify(this.verifier.verifyAuthentication, {
      response, expectedChallenge: target.expectedChallenge,
      credential: { id: key.credentialId, publicKey: key.publicKey, counter: key.counter },
    });
    authorize(ctx.sessions.isOpen(ctx.httpSessionId));
    authorize(target.deadline > Date.now() && info?.userVerified && Number.isSafeInteger(info.newCounter)
      && (info.newCounter > key.counter || (key.counter === 0 && info.newCounter === 0)));
    this.database.transaction(() => {
      const current = this.keys.findPasskeyByCredentialId(response.id);
      authorize(current?.userId === ctx.userId && current.id === key.id && current.counter === key.counter
        && Buffer.from(current.publicKey).equals(key.publicKey));
      this.keys.updatePasskeyUsage(key.id, {
        counter: info.newCounter, deviceType: info.credentialDeviceType, backedUp: info.credentialBackedUp,
      });
    }).immediate();
    const { action, id, name, credentialId } = target;
    return { token: this.issue(ctx, 'grant', { action, id, name, credentialId, signer: response.id }) };
  }

  async registrationOptions(ctx, { token }) {
    const grant = this.consume(ctx, 'grant', token);
    authorize(grant.action === 'add' && this.keys.findPasskeyByCredentialId(grant.signer)?.userId === ctx.userId);
    const options = await webauthn.createRegistrationOptions({
      username: ctx.username, webAuthnUserId: decodeWebAuthnUserId(ctx.handle),
      excludeCredentials: this.keys.credentialIds.all(ctx.userId),
    });
    return { options, token: this.issue(ctx, 'register', { name: grant.name, signer: grant.signer }, options.challenge) };
  }

  async register(ctx, { token, response }) {
    const pending = this.consume(ctx, 'register', token);
    const { registrationInfo: info } = await verify(this.verifier.verifyRegistration, {
      response, expectedChallenge: pending.expectedChallenge,
    });
    const key = info?.credential;
    // Doğrulama beklenirken kapatılan oturum işlemi tamamlayamaz.
    authorize(ctx.sessions.isOpen(ctx.httpSessionId));
    authorize(pending.deadline > Date.now() && info?.userVerified && key?.id && key.id === response?.id);
    this.change(ctx.userId, 'PASSKEY_ADDED', () => {
      authorize(this.keys.findPasskeyByCredentialId(pending.signer)?.userId === ctx.userId);
      if (this.keys.findPasskeyByCredentialId(key.id)) {
        throw new ManagementError(409, 'Bu geçiş anahtarı zaten kayıtlı.');
      }
      this.keys.createPasskey({
        userId: ctx.userId, name: pending.name, credentialId: key.id,
        publicKey: key.publicKey, counter: key.counter, transports: key.transports,
        deviceType: info.credentialDeviceType, backedUp: info.credentialBackedUp,
      });
    });
  }

  rename(ctx, id, name) {
    this.change(ctx.userId, 'PASSKEY_RENAMED', () => {
      owned(this.keys.renamePasskey(id, ctx.userId, validName(name)));
    });
  }

  remove(ctx, id, token) {
    const grant = this.consume(ctx, 'grant', token);
    authorize(grant.action === 'remove' && grant.id === id);
    const { sessions, httpSessionId, userId } = ctx;
    const openedWithKey = (entry) => entry.credentialId === grant.credentialId;
    this.database.transaction(() => {
      this.change(userId, 'PASSKEY_REMOVED', () => {
        authorize(this.keys.findOwnedPasskey.get(id, userId)?.credentialId === grant.credentialId);
        authorize(this.keys.findPasskeyByCredentialId(grant.signer)?.userId === userId);
        owned(this.keys.removePasskey(id, userId));
      });
      if (sessions.findOthers(httpSessionId, userId, openedWithKey).length) this.record(userId, 'PASSKEY_SESSIONS_CLOSED');
    }).immediate();
    sessions.closeOthers(httpSessionId, userId, openedWithKey);
    sessions.rebind(httpSessionId, grant.credentialId, grant.signer);
  }
}
