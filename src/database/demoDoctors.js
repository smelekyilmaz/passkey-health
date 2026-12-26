import { UserRepository } from './repositories/user.repository.js';

// Bu kişiler ve muayene ücretleri (TL) kurgusaldır. Hesapların Passkey'i yoktur, bu nedenle giriş yapılamaz.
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
  }))
));

export function seedDemoDoctors(database) {
  const users = new UserRepository(database);
  const makeDoctor = database.prepare(`
    UPDATE users SET role = 'doctor', specialty = ?, approval_mode = 'auto', consultation_fee = ? WHERE id = ?
  `);
  // Önceki sürümde eklenen kurgusal doktorlar. Passkey'i olan hesap gerçek kullanıcıya aittir, değiştirilmez.
  // Daha önce yazılmış ücret korunur.
  const complete = database.prepare(`
    UPDATE users SET approval_mode = 'auto', consultation_fee = COALESCE(consultation_fee, ?)
    WHERE username = ? AND email = ? AND role = 'doctor'
      AND (approval_mode = 'manual' OR consultation_fee IS NULL)
      AND NOT EXISTS (SELECT 1 FROM passkeys WHERE user_id = users.id)
  `);
  return database.transaction(() => {
    let added = 0;
    let updated = 0;
    for (const { specialty, fee, ...account } of demoDoctors) {
      // Ad veya e-posta kullanılıyorsa mevcut hesap olduğu gibi kalır.
      if (users.findUserByUsername(account.username) || users.findUserByEmail(account.email)) {
        updated += complete.run(fee, account.username, account.email).changes;
        continue;
      }
      makeDoctor.run(specialty, fee, users.createUser(account).id);
      added += 1;
    }
    return { added, updated, skipped: demoDoctors.length - added - updated };
  }).immediate();
}
