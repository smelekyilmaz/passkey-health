import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { config } from './env.js';

export const relyingParty = Object.freeze({
  name: config.rpName,
  id: config.rpId,
  origin: config.expectedOrigin,
});

export function createRegistrationOptions({ username, displayName, webAuthnUserId }) {
  return generateRegistrationOptions({
    rpName: relyingParty.name,
    rpID: relyingParty.id,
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

export const verifyRegistration = createRegistrationVerifier();