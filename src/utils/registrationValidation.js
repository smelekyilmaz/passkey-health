export class RegistrationValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RegistrationValidationError';
    this.statusCode = 400;
    this.code = 'INVALID_REGISTRATION_INPUT';
  }
}

// Kayıt ve profil düzenleme aynı ad ve e-posta kurallarını kullanır.
export function readEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new RegistrationValidationError('Geçerli bir e-posta adresi girin.');
  }
  return email;
}

export function readDisplayName(value) {
  const displayName = typeof value === 'string' ? value.trim() : '';
  if (displayName.length > 80 || /[\u0000-\u001f\u007f]/.test(displayName)) {
    throw new RegistrationValidationError('Görünen ad en fazla 80 karakter olabilir.');
  }
  return displayName || null;
}

export function validateRegistrationInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RegistrationValidationError('Kayıt bilgilerini kontrol edip yeniden deneyin.');
  }

  const username = typeof input.username === 'string' ? input.username.trim().toLowerCase() : '';
  const passkeyName = typeof input.passkeyName === 'string' ? input.passkeyName.trim() : '';

  if (username.length < 3 || username.length > 32 || !/^[a-z0-9._-]+$/.test(username)) {
    throw new RegistrationValidationError('Kullanıcı adı 3-32 karakter olmalı; harf, sayı, nokta, alt çizgi veya tire içermelidir.');
  }
  const email = readEmail(input.email);
  const displayName = readDisplayName(input.displayName);
  if (passkeyName.length < 1 || passkeyName.length > 80 || /[\u0000-\u001f\u007f]/.test(passkeyName)) {
    throw new RegistrationValidationError('Passkey adı 1-80 karakter olmalıdır.');
  }

  return { username, email, displayName, passkeyName };
}