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
- **Tamamlandı:** Hasta ve doktor panelleri, randevu oluşturma, iptal ve tamamlama.
- **Tamamlandı:** Kullanıcının kendi güvenlik geçmişi ve mobil uyumlu hesap menüsü.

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

- Genel kayıt ve giriş challenge'ları 5 dakikalık, session-bound ve tek kullanımlıktır.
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
- [x] Aşama 5: Passkey yönetimi
- [x] Aşama 6: Hasta ve doktor panelleri, randevu yönetimi
- [x] Aşama 7: E-sağlık arayüzü ve güvenlik geçmişi
- [x] Aşama 8: [Nihai güvenlik ve entegrasyon testleri](docs/FINAL_SECURITY_REVIEW.md) — 119/119 geçti. Üretim sınırlamaları sürüyor.
- [x] Aşama 8C: Hasta ve davetli doktor kaydı
- [ ] Aşama 9-12: Güvenlik, entegrasyon testleri, rapor ve sunum

## 17. Mevcut geliştirme durumu

Kayıt ve discoverable authentication akışları, DB transaction'ı, temel authenticated session, başlangıç/kayıt/giriş UI'leri tamamlandı. Chrome DevTools Protocol sanal authenticator ile kayıt→giriş→session E2E ve MacBook Chrome + Bitwarden gerçek discoverable giriş doğrulandı. Android gerçek kayıt testi ayrı tutulur. Hesap sayfası ve rol kontrolleri hazır. Geçiş anahtarları Hesabım sayfasından yönetilebilir. Randevu paneli giriş yapan kullanıcının rolüne göre açılır.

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

### Aşama 8C — Yerel doktor daveti ve Bitwarden

1. Proje kökünde sunucuyu `npm start` ile çalıştırın. Açık bir hasta oturumunuz varsa çıkış yapın.
2. Aynı proje ve aynı yerel veritabanı ile ikinci bir yetkili terminalde aşağıdaki komutu çalıştırın.

   ```sh
   node scripts/demo-doctor.js
   ```

3. Terminalde gösterilen tek kullanımlık kodu kopyalayın. Kod 30 dakika geçerlidir. Ekran paylaşımında göstermeyin, sohbete veya loglara yapıştırmayın. Komut yalnızca yerel geliştirme terminalinde çalışır ve mevcut hesapların rolünü değiştirmez.
4. [Yeni hesap oluştur](http://localhost:3000/register.html) ekranında **Doktor kaydı** seçin. Yeni kullanıcı adı, e-posta, ad soyad, uzmanlık, davet kodu ve Passkey adını girin. Demo için kurgusal bilgiler kullanın.
5. **Passkey ile kayıt ol** düğmesini seçin. Bitwarden'da yeni doktor hesabı için ayrı bir kayıt oluşturun. Hastanın Passkey kaydını değiştirmeyin. Başarı mesajı sonrasında **Giriş yapın** bağlantısından doktorun Passkey'ini seçin.
6. Doktor panelini kontrol edin. Çıkış yapıp hasta Passkey'iyle oturum açın. Hasta panelinde **Yenile** ile uzmanlık ve doktor listesini güncelleyin. Uygun bir saatte randevu oluşturun. Doktor hesabıyla randevuyu görüntüleyin. Tamamlama yalnızca başlangıç saatinden itibaren mümkündür.

Başarısız veya iptal edilen WebAuthn işleminde geçerli kod yeniden girilebilir. Kullanılmış veya süresi dolmuşsa yeni kod üretin. Davet, kodu elinde bulundurana tek doktor kaydı hakkı verir. E-posta sahipliği ve mesleki yeterlilik doğrulanmaz. Bu akış yerel demo içindir.

## Aşama 5 — Geçiş Anahtarlarım

Girişten sonra **Hesabım → Geçiş anahtarları** bölümünde ad, oluşturma ve son kullanım tarihi, cihaz türü ve yedekleme durumu görünür. Senkronize edilebilir bir anahtar birden fazla fiziksel cihazda kullanılabilir. Bilinmeyen durumlar ayrıca belirtilir.

1. Yeni Passkey eklemek için ad girin ve mevcut anahtarınızla doğrulayın. 60 saniye içinde kayda devam edip farklı bir sağlayıcı veya güvenlik anahtarı seçin. Yeni kayıt mevcut hesabın WebAuthn kullanıcı kimliğini kullanır.
2. Adı düzenleyip **İsim değiştir** düğmesine basın. Bu ad yalnızca uygulamadaki kaydı değiştirir.
3. **Kaldır** seçeneğini onaylayıp yeniden doğrulayın. Son anahtar kaldırılamaz. Sunucudan kaldırılan kayıtla yeni giriş yapılamaz. Bitwarden veya telefondaki kopya otomatik silinmez.

### Yönetim API’si

Tüm yollar `/api/passkeys` altında oturum gerektirir. Yazma istekleri JSON, aynı origin ve profilden alınan `X-CSRF-Token` başlığı kullanır.

| İstek | İşlev |
| --- | --- |
| GET / | Kullanıcının güvenli kayıt özetleri ve yerel kayıt numaraları |
| POST /reauth/options | Ekleme için `action=add` ve `name`, kaldırma için `action=remove` ve sayısal `id` |
| POST /reauth/verify | Akışın `token` ve WebAuthn `response` değerlerini doğrular, tek kullanımlık işlem yetkisi verir |
| POST /register/options | Ekleme yetkisini tüketir, mevcut credential’ları excludeCredentials ile dışlar |
| POST /register/verify | Yeni akışın `token` ve `response` değerleriyle kaydı tamamlar |
| PATCH /:id | `name` alanını günceller |
| DELETE /:id | Hedefe bağlı kaldırma yetkisini `token` alanında alır |

Yönetim challenge’ları iki dakika geçerlidir. Bir oturumda yalnızca en son yönetim akışı geçerlidir. Anahtar değişikliği ve başarı olayı aynı transaction içinde kaydedilir. Liste ham credential kimliğini ve açık anahtarı içermez. WebAuthn kayıt seçeneklerindeki dışlama listesi tarayıcıya yalnızca yeniden doğrulama sonrasında iletilir.

### Aşama 5 test sonuçları

- **Manuel deneme** — Bitwarden, aynı hesap için mevcut bir geçiş anahtarı bulunduğundan ikinci anahtarın oluşturulmasına izin vermedi. Farklı bir sağlayıcıyla manuel ekleme testi yapılmadı.
- **Otomatik doğrulama** — 93/93 test geçti. İzole bellek veritabanında iki ayrı sanal doğrulayıcıyla CDP testi geçti. İkinci anahtar eklendi (201), yeniden adlandırıldı (204) ve girişte kullanıldı (200). Kaldırma sonrasında (204) silinen anahtarla giriş reddedildi (400). İlk anahtarla giriş başarılı oldu (200).

## Aşama 6 — Hasta ve doktor panelleri

Yalnızca kurgusal demo hesapları kullanın. Uygulama başlangıcında 004 migration’ı otomatik uygulanır. Genel kayıt hasta hesabı açar. Doktor listesi boşsa yukarıdaki **Yerel doktor demosu** adımlarını ayrı bir hesapla uygulayın. Komuttaki son argüman uzmanlıktır. Belirtilmezse Genel Tıp kullanılır.

- Hasta, Hesabım sayfasında kullanıcı adını ve rolünü görür. Uzmanlık, doktor, tarih ve saat seçerek randevu oluşturur. Yaklaşan ve geçmiş kayıtlarını görür. Başlamamış planlı randevusunu iptal edebilir.
- Doktor bugünkü, sonraki günlerdeki ve geçmiş randevularını görür. Başlangıç saati gelmiş planlı kayıtlarını tamamlayabilir. İki panelde de **Yenile** düğmesi güncel durumu getirir.
- Demo takvimi her gün Türkiye saatiyle 09.00–17.00 arasında 30 dakikalık aralıklar sunar. Son başlangıç 16.30’dur. İptal edilen saat tekrar açılır. Hasta veya doktor adına başka bir kullanıcı işlem yapamaz.

### Randevu API’si

Tüm uçlar doğrulanmış oturum gerektirir. Yazma istekleri aynı origin üzerinden JSON ve profil yanıtındaki CSRF değerini taşıyan `X-CSRF-Token` başlığıyla gönderilir. Kimlik oturumdan ve rol güncel kullanıcı kaydından alınır.

| Yöntem ve yol | Rol | İşlem |
| --- | --- | --- |
| GET /api/appointments | Hasta, doktor | Kendi kayıtları ve sunucu zamanı |
| GET /api/appointments/doctors | Hasta | Doktor adı, ID, uzmanlık ve klinik tarihi |
| GET /api/appointments/availability | Hasta | `doctorId` ve `date=YYYY-MM-DD` için boş saatler |
| POST /api/appointments | Hasta | Sayısal `doctorId` ve listeden seçilen UTC milisaniye `startsAt` ile kayıt |
| PATCH /api/appointments/:id/cancel | Hasta | Boş JSON nesnesiyle iptal |
| PATCH /api/appointments/:id/complete | Doktor | Boş JSON nesnesiyle tamamlama |

Oturumsuz erişim 401, yetersiz rol veya güvenlik doğrulaması 403, bulunamayan ya da başka hesaba ait kayıt 404, geçersiz girdi 400, çakışma veya geçersiz durum geçişi 409 döndürür.

## Aşama 7 — Hesap menüsü ve güvenlik geçmişi

Girişten sonra Randevular, Geçiş anahtarları ve Güvenlik geçmişi bağlantılarıyla bölümler arasında geçebilirsiniz. Hasta panelinde sıradaki randevu ve yaklaşan kayıt sayısı, doktor panelinde günün toplamı ve tamamlanan kayıt sayısı görünür. Görseller ve ikonlar yerel SVG dosyalarıdır.

`GET /api/auth/security-events` yalnızca geçerli oturuma bağlı hesaba ait en yeni 50 kaydı döndürür. Yanıtın `events` dizisinde her kayıt yalnızca `eventType` ve UTC milisaniye cinsinden `createdAt` içerir. İstemci bu değerleri Türkçe açıklama ve Türkiye saatiyle gösterir. Kullanıcı seçimi sorgu parametrelerinden alınmaz. Yanıt önbelleğe alınmaz.

Görünüm yalnızca veritabanında hesaba bağlanan kayıtları gösterir. Anonim denemeler ve kaydedilmemiş çıkışlar listelenmez. Geçmiş açıldığında ve Yenile düğmesi kullanıldığında liste yeniden alınır. Bu aşamada yeni migration veya çalışma zamanı bağımlılığı yoktur.


## Aşama 7B — Görsel iyileştirmeler

Randevu ve Passkey işlemleri ortak başarı bildirimi kullanır. Tarih alanının altında Türkçe seçim görünür. [35 görünümün değerlendirmesi](docs/UI_7B.md) ve [doğrulama kapsamı](docs/TEST_PLAN.md) belgelenmiştir.
