# Passkey Health

## Passkey Destekli Kimlik Doğrulama Uygulaması

Passkey Health, e-sağlık ve klinik randevu yönetimi senaryosunda WebAuthn tabanlı parolasız kimlik doğrulamayı geliştiren bir üniversite dönem projesidir. Teslim tarihi 28.12.2026'dır.

## 1. Proje hakkında

Proje, kullanıcıların parola oluşturmadan WebAuthn Passkey ile hesap oluşturup ilerleyen aşamalarda giriş yapabilmesini ve kayıtlı credential'larını yönetebilmesini hedefler. Gerçek kayıt doğrulaması sunucu tarafında yapılır; biyometrik veri ve private key sunucuya gönderilmez.

## 2. Projenin amacı

WebAuthn akışlarını anlaşılır, test edilebilir ve sunulabilir bir uygulamada göstermek; klinik sistem senaryosu için güvenli bir temel oluşturmaktır. Zorunlu öncelikler Passkey kaydı, Passkey ile giriş ve credential yönetimidir.

## 3. Temel özellikler

- **Geliştirildi:** Registration options, geçici challenge ve kayıt doğrulama endpoint'leri.
- **Geliştirildi:** Doğrulanan kullanıcı/Passkey bilgisinin SQLite'a atomik kaydı.
- **Geliştirildi:** Kayıt formu, tarayıcı WebAuthn desteği ve platform authenticator durum ekranı.
- **Tamamlandı:** Android Chrome üzerinde parmak iziyle gerçek Passkey kaydı ve sunucu doğrulaması.
- **Tamamlandı:** MacBook Chrome + Bitwarden üzerinde gerçek discoverable Passkey giriş ve authenticated session.
- **Planlandı:** Passkey yönetimi, kullanıcı paneli ve güvenlik geçmişi.

Otomatik kayıt testleri bazı doğrulama sonuçlarını stub ile kurar; bunlar gerçek authenticator veya gerçek WebAuthn attestation testi değildir.

## 4. Kullanılan teknolojiler

- Node.js 22+, Express 5 ve ES Modules
- HTML5, CSS3 ve Vanilla JavaScript
- SQLite ve `better-sqlite3`
- `@simplewebauthn/server` ve `@simplewebauthn/browser` 14.2.0
- `express-session`, Helmet, dotenv ve express-rate-limit
- Node.js test runner ve Supertest

## 5. Sistem mimarisi

Tarayıcıdaki kayıt formu aynı origin üzerindeki registration API'siyle konuşur. Express girdileri ve Origin'i denetler; anonim kayıt session'ı ve kısa ömürlü challenge oluşturur. SimpleWebAuthn response'u sunucuda doğrular. Başarıdan sonra kullanıcı, credential ve güvenlik olayı SQLite transaction'ında saklanır.

Challenge ve express-session varsayılan MemoryStore tek süreçli geliştirme içindir. Yeniden başlatmada geçici state kaybolur ve çok süreç arasında paylaşılmaz; üretimde ortak TTL destekli store ve HTTPS gereklidir.

## 6. Proje klasör yapısı

```text
public/                         HTML, CSS, JS ve yerel browser bundle
src/config/                     Ortam ve WebAuthn yapılandırması
src/controllers/                HTTP kontrolcüleri
src/database/migrations/        SQL migration'ları
src/database/repositories/      Parametreli veri erişimi
src/middleware/                 Origin, rate limit ve hata middleware'leri
src/routes/                     API rotaları
src/services/                   Registration ve challenge servisleri
src/utils/                      Kayıt girdisi doğrulama yardımcıları
tests/                          Otomatik testler
docs/                           Proje, mimari, DB ve kayıt belgeleri
data/                           Yerel SQLite veritabanı (Git dışı)
```

## 7. Kurulum gereksinimleri

- Git
- Node.js 22 veya üzeri ve npm
- WebAuthn destekleyen güncel tarayıcı
- Gerçek kayıt demonstrasyonu için uyumlu platform authenticator, harici güvenlik anahtarı veya desteklenen telefon/hybrid authenticator

## 8. Kurulum adımları

```sh
git clone https://github.com/<kullanici-adiniz>/passkey-health.git
cd passkey-health
npm ci
cp .env.example .env
```

`npm ci`, lockfile'daki sürümleri kurar. `@simplewebauthn/browser` UMD bundle'ı proje içinde `public/js/vendor/` altında bulunur; ayrı frontend build veya `node_modules` statik sunumu gerekmez.

## 9. Ortam değişkenleri

`.env.example` gizli değer içermez. `.env` için `SESSION_SECRET` değerini yerel olarak üretin ve yalnızca `.env` dosyasına yazın:

```sh
openssl rand -base64 48
```

Çıktıyı `SESSION_SECRET=` satırına ekleyin. `.env` paylaşılmamalı ve Git'e eklenmemelidir. Geliştirme varsayılanları `HOST=localhost`, `RP_ID=localhost` ve `EXPECTED_ORIGIN=http://localhost:3000` şeklindedir. Üretimde HTTPS kullanılmalıdır.

Cloudflare veya benzeri tek HTTPS reverse proxy arkasında çalışırken `TRUST_PROXY=1` ayarlanabilir. Bu değer yalnızca tam olarak bir güvenilen proxy hop'u bulunduğunda kullanılmalıdır; doğrudan erişim veya birden fazla proxy hop'u için etkinleştirilmemelidir.

## 10. Veritabanı kurulumu

```sh
npm run db:migrate
```

Komut `data/passkey.sqlite` veritabanını ve migration tablolarını oluşturur. Sunucu da açılışta bekleyen migration'ları uygular. SQLite dosyaları ve WAL yan dosyaları `.gitignore` kapsamındadır. Şema ayrıntıları için [DATABASE.md](docs/DATABASE.md) belgesine bakın.

## 11. Uygulamayı çalıştırma

```sh
npm start
npm run dev
```

`npm start` normal başlatma, `npm run dev` Node.js `--watch` geliştirme başlatmasıdır. Uygulama <http://localhost:3000> adresinde; kayıt sayfası <http://localhost:3000/register.html>, giriş sayfası <http://localhost:3000/login.html> adresindedir.

## 12. Testleri çalıştırma

```sh
npm test
npm audit
```

Testler izole bellek veya geçici dosya veritabanı kullanır; geliştirme DB'sine yazmaz. Son doğrulamada 73 otomatik test geçti. Bu sayı gerçek cihazla Passkey üretildiği anlamına gelmez.

## 13. WebAuthn kayıt akışı

1. Kullanıcı kayıt formunu gönderir.
2. `POST /api/auth/register/options` girdileri doğrular ve geçici registration state ile options üretir.
3. Browser paketi `startRegistration({ optionsJSON })` çağrısıyla WebAuthn ceremony'yi başlatır.
4. Kullanıcı tarayıcı/authenticator ekranındaki adımı kendisi onaylar.
5. `POST /api/auth/register/verify`, challenge, origin, RP ID, imza ve kullanıcı doğrulamasını kontrol eder.
6. Başarıda user, Passkey ve `REGISTER_SUCCESS` tek transaction'da saklanır.

Android Chrome üzerinde HTTPS tunnel ile parmak iziyle gerçek Passkey kaydı tamamlandı. Ayrıntılı sonuçlar ve diğer cihazlar için manuel adımlar [PASSKEY_REGISTRATION.md](docs/PASSKEY_REGISTRATION.md) içindedir.

## 14. WebAuthn authentication akışı

1. Kullanıcı `/login.html` üzerinden Passkey ile giriş ister.
2. `POST /api/auth/login/options` discoverable credential options ve 5 dakikalık challenge üretir.
3. Browser `startAuthentication({ optionsJSON })` ile kayıtlı Passkey'i seçer.
4. `POST /api/auth/login/verify` credential, userHandle, challenge, origin, RP ID, imza ve UV doğrular.
5. Başarıda counter/last-used/last-login ve LOGIN_SUCCESS atomik güncellenir; session regeneration sonrası authenticated session oluşur.
6. `GET /api/auth/session` yalnızca authenticated boolean döndürür.

Chrome DevTools Protocol sanal authenticator ile kayıt→giriş→session E2E doğrulandı. MacBook Chrome + Bitwarden üzerinde gerçek discoverable giriş ve authenticated session tamamlandı. Android gerçek kayıt testi ayrı tutulur. Ayrıntılar [AUTHENTICATION.md](docs/AUTHENTICATION.md) içindedir.

## 15. Güvenlik yaklaşımı

- Challenge'lar 5 dakikalık, session-bound ve tek kullanımlıktır.
- Registration API Origin, JSON content-type, rate limit ve CSRF token denetimi uygular.
- Session cookie `HttpOnly`, `SameSite=Strict`; production'da `Secure` olur.
- SQL prepared statement kullanılır; registration yanıtı credential/public key içermez.
- `.env`, SQLite, WAL/SHM, log ve private-key uzantıları ignore edilir.
- Parola, private key veya biyometrik veri tutulmaz. E-posta doğrulanmış kabul edilmez.

## 16. Geliştirme yol haritası

- [x] Aşama 0: Temel altyapı
- [x] Aşama 1: Veritabanı mimarisi
- [x] Aşama 2: Passkey kaydı (Android Chrome gerçek authenticator doğrulaması tamamlandı)
- [x] Aşama 3: Passkey ile giriş (Bitwarden gerçek discoverable giriş tamamlandı)
- [x] Aşama 4: Oturum ve yetkilendirme
- [ ] Aşama 5: Passkey yönetimi
- [ ] Aşama 6-12: Panel, güvenlik geçmişi, tasarım, güvenlik, entegrasyon testleri, rapor ve sunum

## 17. Mevcut geliştirme durumu

Kayıt ve discoverable authentication akışları, DB transaction'ı, temel authenticated session, başlangıç/kayıt/giriş UI'leri tamamlandı. Chrome DevTools Protocol sanal authenticator ile kayıt→giriş→session E2E ve MacBook Chrome + Bitwarden gerçek discoverable giriş doğrulandı. Android gerçek kayıt testi ayrı tutulur. Hesap sayfası ve rol kontrolleri hazır. Paneller ve Passkey yönetimi sonraki aşamalara bırakıldı.

## 18. Dokümantasyon

- [Proje planı](docs/PROJECT_PLAN.md)
- [Mimari](docs/ARCHITECTURE.md)
- [Veritabanı](docs/DATABASE.md)
- [Test planı](docs/TEST_PLAN.md)
- [Passkey kayıt ve manuel doğrulama](docs/PASSKEY_REGISTRATION.md)
- [Passkey authentication](docs/AUTHENTICATION.md)
## Aşama 4 — Oturum ve roller

81/81 otomatik test geçti. Bitwarden ile kayıt, giriş ve oturum manuel doğrulandı. İzole CDP testinde sanal authenticator ile hasta erişimi, doktor erişiminin reddi ve güvenli çıkış doğrulandı.

Girişten sonra `/account.html` açılır. Sayfa kişisel bilgileri yalnızca korumalı API üzerinden alır. `src/config/env.js` içindeki `sessionIdleMs` 30 dakika, `sessionAbsoluteMs` 8 saattir. API etkinliği hareketsizlik süresini yeniler. MemoryStore süresi geçmiş kayıtları okurken temizler, kullanılmayan kayıtlar bellekte kalabilir. Üretime uygun değildir.

- `GET /api/auth/session` anonim kullanıcı için de 200 ve authenticated=false döndürür.
- `GET /api/auth/profile` kullanıcı adı, güncel rol ve çıkış için CSRF token'ı sağlar.
- `GET /api/auth/patient` ve `GET /api/auth/doctor` yalnızca ilgili role açıktır. Oturum yoksa 401, rol uyuşmazsa 403 döner.
- `POST /api/auth/logout` aynı origin ve `X-CSRF-Token` gerektirir. Başarıda sunucu oturumu ve cookie silinir, 204 döner.

### Yerel doktor demosu

002 migration'ı mevcut hesaplara patient rolü verir. Yeni kayıtlar da patient olur. Ayrı bir demo hesabı kaydedin, Passkey ile girişini doğrulayıp çıkın ve sunucuyu durdurun. Yalnızca kendi doğruladığınız demo hesabınız için aynı yerel DB ile aşağıdaki komutu çalıştırın. Örnek değerleri değiştirin.

```sh
node scripts/demo-doctor.js demo.doctor doctor@example.test
npm start
```

Komut yalnızca localhost geliştirme ortamında eşleşen, daha önce giriş yapmış hastanın rolünü kalıcı olarak değiştirir. Tekrar girişte Hesabım sayfasında Doktor görünür.
