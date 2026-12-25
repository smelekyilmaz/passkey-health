import { UserRepository } from './repositories/user.repository.js';

// Bu kişiler kurgusaldır. Hesapların Passkey'i yoktur, bu nedenle giriş yapılamaz.
const doctorsByDepartment = {
  'Kardiyoloji': ['Defne Karaçay', 'Tolga Saruhanlı', 'Nihan Yelkenci'],
  'Dahiliye': ['Barış Ormancı', 'Selin Taşpınar', 'Kerem Uluçınar'],
  'Göz Hastalıkları': ['Aslıhan Bozdoğan', 'Mert Çamlıbel', 'Pelin Gökdere'],
  'Kulak Burun Boğaz': ['Yiğit Karabulak', 'Esra Günebakan', 'Cem Yalınkaya'],
  'Ortopedi': ['Alper Kocadağ', 'Burcu Sönmezer', 'Hakan Değirmenli'],
  'Dermatoloji': ['Zeynep Akpınarlı', 'İlker Sazlıdere', 'Melis Yakupoğlu'],
  'Çocuk Sağlığı': ['Gökçe Baharlı', 'Emre Tütüncüler', 'Derya Işıldar'],
  'Nöroloji': ['Koray Altınbaşak', 'Sibel Çınarlı', 'Ufuk Denizhan'],
  'Kadın Hastalıkları ve Doğum': ['Ebru Karlıdağ', 'Nazlı Örencik', 'Serhat Bademli'],
  'Üroloji': ['Volkan Taşdelenler', 'İrem Kumcuoğlu', 'Tamer Güneysu'],
  'Psikiyatri': ['Ceren Yücesoylu', 'Arda Bulutlu', 'Feride Soğancı'],
  'Fizik Tedavi ve Rehabilitasyon': ['Levent Kayalıdere', 'Özge Harmancık', 'Sinan Çeltikçi'],
};

function asciiName(name) {
  return name.toLocaleLowerCase('tr').replaceAll('ı', 'i')
    .normalize('NFD').replace(/\p{Diacritic}/gu, '').replaceAll(' ', '.');
}

export const demoDoctors = Object.entries(doctorsByDepartment).flatMap(([specialty, names]) => (
  names.map((name) => ({
    username: 'demo.' + asciiName(name),
    email: asciiName(name) + '@demo-doktor.invalid',
    displayName: 'Dr. ' + name,
    specialty,
  }))
));

export function seedDemoDoctors(database) {
  const users = new UserRepository(database);
  const makeDoctor = database.prepare("UPDATE users SET role = 'doctor', specialty = ? WHERE id = ?");
  return database.transaction(() => {
    let added = 0;
    for (const { specialty, ...account } of demoDoctors) {
      // Ad veya e-posta kullanılıyorsa mevcut hesap olduğu gibi kalır.
      if (users.findUserByUsername(account.username) || users.findUserByEmail(account.email)) continue;
      makeDoctor.run(specialty, users.createUser(account).id);
      added += 1;
    }
    return { added, skipped: demoDoctors.length - added };
  }).immediate();
}
