import { UserRepository } from './repositories/user.repository.js';

// Bu kişiler, muayene ücretleri (TL), deneyim yılları ve tanıtımlar kurgusaldır. Hesapların Passkey'i yoktur, bu nedenle giriş yapılamaz.
const doctorsByDepartment = {
  'Kardiyoloji': [900, 'Defne Karaçay', 'Tolga Saruhanlı', 'Nihan Yelkenci'],
  'Dahiliye': [700, 'Barış Ormancı', 'Selin Taşpınar', 'Kerem Uluçınar'],
  'Göz Hastalıkları': [750, 'Aslıhan Bozdoğan', 'Mert Çamlıbel', 'Pelin Gökdere'],
  'Kulak Burun Boğaz': [700, 'Yiğit Karabulak', 'Esra Günebakan', 'Cem Yalınkaya'],
  'Ortopedi': [850, 'Alper Kocadağ', 'Burcu Sönmezer', 'Hakan Değirmenli'],
  'Dermatoloji': [800, 'Zeynep Akpınarlı', 'İlker Sazlıdere', 'Melis Yakupoğlu'],
  'Çocuk Sağlığı': [650, 'Gökçe Baharlı', 'Emre Tütüncüler', 'Derya Işıldar'],
  'Nöroloji': [950, 'Koray Altınbaşak', 'Sibel Çınarlı', 'Ufuk Denizhan'],
  'Kadın Hastalıkları ve Doğum': [900, 'Ebru Karlıdağ', 'Nazlı Örencik', 'Serhat Bademli'],
  'Üroloji': [850, 'Volkan Taşdelenler', 'İrem Kumcuoğlu', 'Tamer Güneysu'],
  'Psikiyatri': [1000, 'Ceren Yücesoylu', 'Arda Bulutlu', 'Feride Soğancı'],
  'Fizik Tedavi ve Rehabilitasyon': [600, 'Levent Kayalıdere', 'Özge Harmancık', 'Sinan Çeltikçi'],
};

function asciiName(name) {
  return name.toLocaleLowerCase('tr').replaceAll('ı', 'i')
    .normalize('NFD').replace(/\p{Diacritic}/gu, '').replaceAll(' ', '.');
}

export const demoDoctors = Object.entries(doctorsByDepartment).flatMap(([specialty, [baseFee, ...names]]) => (
  names.map((name, index) => ({
    username: 'demo.' + asciiName(name),
    email: asciiName(name) + '@demo-doktor.invalid',
    displayName: 'Dr. ' + name,
    specialty,
    fee: baseFee + index * 100,
    experienceYears: 4 + (name.length * 7 + index * 5) % 25,
    bio: `${specialty} bölümünde muayene ve kontrol randevuları verir. Bu kişi ve bilgiler demo için kurgulanmıştır.`,
  }))
));

export function seedDemoDoctors(database) {
  const users = new UserRepository(database);
  const makeDoctor = database.prepare(`
    UPDATE users SET role = 'doctor', specialty = @specialty, approval_mode = 'auto', consultation_fee = @fee,
      experience_years = @experienceYears, bio = @bio WHERE id = @id
  `);
  // Önceki sürümde eklenen kurgusal doktorlar. Passkey'i olan hesap gerçek kullanıcıya aittir, değiştirilmez.
  // Daha önce yazılmış ücret ve tanıtım korunur.
  const complete = database.prepare(`
    UPDATE users SET approval_mode = 'auto', consultation_fee = COALESCE(consultation_fee, @fee),
      experience_years = COALESCE(experience_years, @experienceYears), bio = COALESCE(bio, @bio)
    WHERE username = @username AND email = @email AND role = 'doctor'
      AND (approval_mode = 'manual' OR consultation_fee IS NULL OR experience_years IS NULL OR bio IS NULL)
      AND NOT EXISTS (SELECT 1 FROM passkeys WHERE user_id = users.id)
  `);
  return database.transaction(() => {
    let added = 0;
    let updated = 0;
    for (const doctor of demoDoctors) {
      const { username, email, displayName, specialty, fee, experienceYears, bio } = doctor;
      // Ad veya e-posta kullanılıyorsa mevcut hesap olduğu gibi kalır.
      if (users.findUserByUsername(username) || users.findUserByEmail(email)) {
        updated += complete.run({ username, email, fee, experienceYears, bio }).changes;
        continue;
      }
      const { id } = users.createUser({ username, email, displayName });
      makeDoctor.run({ id, specialty, fee, experienceYears, bio });
      added += 1;
    }
    return { added, updated, skipped: demoDoctors.length - added - updated };
  }).immediate();
}
