import { SecurityEventRepository } from '../database/repositories/securityEvent.repository.js';
import { ProfileRepository } from '../database/repositories/profile.repository.js';
import { RegistrationValidationError, readDisplayName, readEmail } from '../utils/registrationValidation.js';

const editable = ['displayName', 'email', 'avatarColor'];
const avatarColors = ['teal', 'blue', 'violet', 'rose', 'orange', 'green', 'pink', 'slate'];

export class ProfileError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Ad ve e-posta kayıttaki kurallarla okunur. Listede olmayan her alan reddedilir.
function readProfile(body, role) {
  const keys = body && typeof body === 'object' && !Array.isArray(body) ? Object.keys(body) : [];
  if (keys.length !== editable.length || !editable.every((key) => keys.includes(key))) {
    throw new ProfileError(400, 'Yalnızca görünen ad, e-posta ve avatar rengi değiştirilebilir.');
  }
  if (typeof body.displayName !== 'string') throw new ProfileError(400, 'Görünen adı kontrol edin.');
  const displayName = readDisplayName(body.displayName);
  if (role === 'doctor' && !displayName) throw new ProfileError(400, 'Doktor hesabında görünen ad boş bırakılamaz.');
  if (!avatarColors.includes(body.avatarColor)) throw new ProfileError(400, 'Listedeki avatar renklerinden birini seçin.');
  return { displayName, email: readEmail(body.email), avatarColor: body.avatarColor };
}

export class ProfileService {
  constructor(database) {
    this.database = database;
    this.repo = new ProfileRepository(database);
    this.events = new SecurityEventRepository(database);
  }

  read(userId) {
    return this.repo.find.get(userId);
  }

  // Kullanıcı kimliği ve rol oturumdan gelir. Hesap hareketine yalnızca olay türü ve zamanı yazılır.
  update(userId, role, body) {
    let values;
    try {
      values = readProfile(body, role);
    } catch (error) {
      if (error instanceof RegistrationValidationError) throw new ProfileError(400, error.message);
      throw error;
    }
    return this.database.transaction(() => {
      if (this.repo.emailOwner.get(values.email, userId)) {
        throw new ProfileError(409, 'Bu e-posta adresi başka bir hesapta kullanılıyor. Farklı bir adres girin.');
      }
      if (this.repo.save.run({ ...values, userId, now: Date.now() }).changes) {
        this.events.createSecurityEvent({ userId, eventType: 'PROFILE_UPDATED', success: true });
      }
      return values;
    }).immediate();
  }
}
