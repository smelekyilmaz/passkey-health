# Passkey Health Proje Talimatları

## Projenin amacı

WebAuthn standardıyla parola gerektirmeyen kimlik doğrulamayı öğrenilebilir ve sunulabilir biçimde uygulamak. Proje, e-sağlık ve klinik randevu yönetimi senaryosuna göre aşamalı geliştirilecektir.

## Akademik gereksinimler

- Çalışan web uygulaması, veri saklama, kullanıcı arayüzü, otomatik test ve kurulum dokümantasyonu.
- Teknik proje dokümanı, 10–15 dakikalık sunum ve canlı demonstrasyon.
- Teslim tarihi: 28.12.2026.

## Öncelikli zorunlu özellikler

1. Gerçek WebAuthn Passkey kaydı ve sunucu tarafı doğrulaması.
2. Gerçek Passkey ile parola gerektirmeyen giriş.
3. Kaydedilmiş WebAuthn credential'larının yönetimi.

Senkronize Passkey credential'ı ile fiziksel cihazı aynı kavram gibi sunma; doğrulanamayan cihaz ayrıntılarını uydurma.

## Teknolojiler

- Node.js 22+, Express.js, ES Modules.
- HTML, CSS ve tarayıcı JavaScript'i.
- SQLite; seçilen yerel sürücü `better-sqlite3`.
- `@simplewebauthn/server` ve `@simplewebauthn/browser`.
- `express-session`, Helmet, dotenv, express-rate-limit.
- Node.js yerleşik test runner ve Supertest.

## Kodlama standartları

- Değişken ve fonksiyon adları İngilizce; kullanıcı arayüzü ve dokümantasyon Türkçe.
- Küçük, sorumluluğu belirli modüller; gereksiz bağımlılık ve mimari karmaşıklık ekleme.
- Aşama kapsamı dışında kalan tablo, kimlik doğrulama ve kullanıcı verisi ekleme.
- Her geliştirme aşamasında README ve CHANGELOG'u güncelle; değişen dosyaları ve test sonuçlarını bildir.

## Güvenlik kuralları

- WebAuthn challenge'ları süreli ve tek kullanımlık olmalı; origin, RP ID, imza ve kullanıcı doğrulaması sunucuda doğrulanmalı.
- Biyometrik veri ve özel anahtar sunucuda saklanmamalı; parola oluşturulmamalı.
- SQL sorgularında parametre kullan; session güvenliğini ve CSRF korumasını ilgili aşamada uygula.
- Gizli değerleri kaynak koda yazma; `.env` Git dışında kalmalı ve `.env.example` gerçek sır içermemeli.
- Üretimde HTTPS zorunlu; güvenlik denetimlerini kapatarak hata giderme.
- Reverse proxy kullanılırsa `TRUST_PROXY=1` yalnızca tam olarak bir güvenilen proxy hop'u için etkinleştirilmelidir.

## Veritabanı kuralları

- Bağlantı ve migration kodu `src/database/` altında; repository'ler bağlantıyı constructor ile alır.
- Geliştirme veritabanı `data/passkey.sqlite`; testler yalnızca `:memory:` veya geçici test dosyası kullanır.
- UTC Unix milisaniye timestamp ve parametreli SQLite sorguları kullan.
- WebAuthn user ID 32 kriptografik rastgele baytın Base64URL biçimidir; kullanıcı adı/e-posta trim edilip küçük harfe çevrilir.
- Credential ID'yi SimpleWebAuthn'dan geldiği Base64URL biçiminde sakla; public key BLOB'dur ve okurken `Uint8Array` yap.
- `deviceType` yalnızca `singleDevice`/`multiDevice`, bilinmeyen backup durumu `null` olmalıdır. Passkey credential'ını fiziksel cihazın kesin kimliği gibi gösterme.
- Güvenli Passkey listesi public key, credential ID veya gereksiz teknik alan döndürmez. Yeniden adlandırma/kaldırma sorguları kullanıcı kimliğini de sınırlar.
- Ekleme ve kaldırmada oturuma, kullanıcıya, işleme ve hedefe bağlı tek kullanımlık WebAuthn onayı gerekir. Son anahtarı koruyan sayım ve silme aynı IMMEDIATE transaction içinde kalır.
- Randevu sahibi oturumdan, rol DB'den alınır. Doktor-saat ve hasta-saat için bekleyen veya planlanmış kayıt tekilliğini SQLite indeksleri korur. Hasta kendi talebini geri çeker veya başlamamış randevusunu iptal eder. Doktor kendi talebini onaylar veya reddeder, başlamamış randevusunu iptal eder veya taşır, başlamış randevusunu tamamlar veya "Gelmedi" yapar. Hasta da kendi bekleyen veya planlanmış randevusunu başlamadan taşıyabilir, elle onaylayan doktorda durum yeniden bekleyen olur. Durum geçişinin koşulu UPDATE içinde kalır, kayıt silinmez. Hafta sonu, sabit resmî tatil, 12.00–13.00 öğle arası, 60 gün ve kapalı saat kuralları alma, onay ve taşımada sunucuda uygulanır. Randevu nedeni yalnızca o hasta ve doktora döner, loglanmaz. Ücret talep anında veritabanından kopyalanır, istemciden alınmaz ve sonradan değişmez. Gerçek ödeme ve kart bilgisi eklenmez. Gerçek hasta verisi kullanma.
- Her randevu değişikliği, hareketi ve bildirimi aynı transaction içinde yazılır. Randevu bildirimi yalnızca karşı tarafa gider ve neden, muayene türü, bölüm veya ücret içermez. Hatırlatma yalnızca hasta bildirimlerini okuduğunda, randevu ve gün başına bir kez yazılır. Yeni oturum ve yeni Passkey bildirimi yalnızca hesap sahibine gider. Kendiliğinden çalışan istekler `resolveUser(database, { passive: true })` kullanır, oturum süresini uzatamaz. Eski randevular için hareket uydurma.
- Doktor özeti, önceki randevular ve doktor notu yalnızca `/api/doctor` altından, oturumdaki doktorun kimliğiyle sınırlı döner. Not `doctor_notes` tablosundadır. Randevu, bildirim, hareket, fiş, `.ics` ve log kodu bu tabloyu okumaz.
- Favori, bekleme listesi ve puan yalnızca `/api/patient` altından, oturumdaki hastanın kimliğiyle sınırlı işlenir. Bekleme bildirimi, saati açan işlemle aynı transaction içinde yazılır ve yalnızca tamamen dolu gün açıldığında gider. Puan doktora dönen hiçbir yanıta eklenmez, 3'ten az puanda ortalama döndürülmez. `demo:seed` doktorlarına puan, ödül veya başarı ekleme. Kurgusal puan yalnızca `demo:visits` komutunun kendi hastalarına yazılır ve README'de kurgusal olduğu belirtilir.
- Güvenlik geçmişinde yalnızca oturum sahibinin kaydedilmiş olay türünü ve zamanını göster. Kullanıcı kaynaklı metinleri textContent veya form değeri olarak işle.
- Migration'ları transaction içinde çalıştır; uygulanan sürümü koru, tabloları açılışta silme.
- SQLite dosyaları, WAL yan dosyaları ve `.env` Git dışında kalır; veritabanı `public/` içinde olamaz.

## Geliştirme aşamaları

- [x] Aşama 0: Proje kurulumu ve temel altyapı
- [x] Aşama 1: Veritabanı mimarisi
- [x] Aşama 2: Passkey kayıt sistemi (Android Chrome gerçek authenticator doğrulaması tamamlandı)
- [x] Aşama 3: Passkey giriş sistemi (Bitwarden gerçek discoverable giriş tamamlandı)
- [x] Aşama 4: Oturum ve yetkilendirme yönetimi
- [x] Aşama 5: Cihaz ve Passkey yönetimi
- [x] Aşama 6: Hasta ve doktor panelleri, randevu yönetimi
- [x] Aşama 7: Erişilebilir e-sağlık arayüzü ve güvenlik geçmişi
- [x] Aşama 8: Nihai güvenlik ve entegrasyon testleri
- [x] Aşama 8C: Hasta ve davetli doktor kaydı
- [ ] Aşama 9: Güvenlik kontrolleri
- [ ] Aşama 10: Entegrasyon ve fonksiyon testleri
- [ ] Aşama 11: Teknik dokümantasyon
- [ ] Aşama 12: Sunum ve teslim hazırlığı

Sonraki aşama: Aşama 9 yalnızca kullanıcı onayından sonra.

## Klasör yapısı

```text
public/                 Tarayıcıya sunulan HTML, CSS, JS ve statik varlıklar
src/config/             Ortam yapılandırması
src/controllers/        HTTP kontrolcüleri
src/database/migrations/ SQLite şema değişiklikleri (Aşama 1'den itibaren)
src/database/repositories/ Parametreli veri erişim katmanı
src/middleware/         Ortak Express middleware'leri
src/routes/             HTTP rotaları
src/services/           İş kuralları ve WebAuthn servisleri
src/utils/              Paylaşılan yardımcılar
tests/                  Otomatik testler
docs/                   Proje ve test belgeleri
data/                   Yerel veritabanı dosyaları
```

## Test kuralları

- Oturum 30 dakika hareketsizlikte veya 8 saatte biter. Rol her korumalı istekte DB üzerinden doğrulanır. Genel kayıt yalnızca patient oluşturur. Doktor kaydı için süreli davet aynı IMMEDIATE transaction içinde tüketilir. Passkey kaldırılınca onunla açılmış diğer oturumlar aynı adımda kapatılır. Oturum listesi gerçek oturum kimliği, IP veya ham User-Agent döndürmez. Oturum kimliği ve token loglanmaz.
- Registration testlerinde verifier stub kullanılmışsa bunu gerçek authenticator doğrulaması gibi raporlama.
- Challenge/session state production'da çok süreçli dağıtıma uygun paylaşılmış store'a geçirilmeden kullanılmamalıdır.

## Git çalışma düzeni

- Her geliştirme aşamasından önce `git status` ve aktif branch'i kontrol et; kullanıcı değişikliklerini koru.
- Özelliği uygula, ilgili testleri çalıştır, README/CHANGELOG ve gerekiyorsa teknik belgeleri güncelle.
- Commit öncesi `git diff --check`, staging dosya listesi ve hassas dosya kontrolü yap.
- Commit mesajlarında Conventional Commits biçimini kullan (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `style:`, `chore:`).
- `.env`, SQLite veritabanları/yan dosyaları, `node_modules`, private key ve kişisel verileri commit etme.
- Kullanıcı açıkça istemedikçe commit oluşturma veya GitHub'a push etme; push öncesinde hedef repository ve görünürlüğü doğrula.
- Force push, geçmiş silme ve çalışma ağacını temizleyen yıkıcı Git komutlarını kullanma.