import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { config } from './env.js';

export const relyingParty = Object.freeze({
  name: config.rpName,
  id: config.rpId,
  origin: config.expectedOrigin,
});

export function createRegistrationOptions({ username, displayName, webAuthnUserId, excludeCredentials = [] }) {
  return generateRegistrationOptions({
    rpName: relyingParty.name,
    rpID: relyingParty.id,
    excludeCredentials,
    userName: username,
    userID: webAuthnUserId,
    userDisplayName: displayName || username,
    attestationType: 'none',
    authenticatorSelection: {
      residentKey: 'required',
      userVerification: 'required',
    },
  });
}

export function createRegistrationVerifier(verify = verifyRegistrationResponse) {
  return ({ response, expectedChallenge }) => verify({
    response,
    expectedChallenge,
    expectedOrigin: relyingParty.origin,
    expectedRPID: relyingParty.id,
    requireUserVerification: true,
  });
}

export function createAuthenticationOptions() {
  return generateAuthenticationOptions({
    rpID: relyingParty.id,
    allowCredentials: [],
    timeout: 60 * 1000,
    userVerification: 'required',
  });
}

export function createAuthenticationVerifier(verify = verifyAuthenticationResponse) {
  return ({ response, expectedChallenge, credential }) => verify({
    response,
    expectedChallenge,
    expectedOrigin: relyingParty.origin,
    expectedRPID: relyingParty.id,
    credential,
    requireUserVerification: true,
  });
}

export const verifyRegistration = createRegistrationVerifier();
export const verifyAuthentication = createAuthenticationVerifier();