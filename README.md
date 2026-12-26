# Passkey Health

## Passkey Destekli Kimlik Doğrulama Uygulaması

Passkey Health, e-sağlık ve klinik randevu yönetimi senaryosunda WebAuthn tabanlı parolasız kimlik doğrulamayı geliştiren bir üniversite dönem projesidir. Teslim tarihi 28.12.2026'dır.

## 1. Projenin amacı

Kullanıcılar parola oluşturmadan Passkey ile hesap açar, giriş yapar ve kayıtlı Passkey'lerini yönetir. Hasta ve doktor hesapları randevu işlemlerini kendi panellerinden yürütür. Doğrulama sunucuda yapılır; biyometrik veri ve özel anahtar sunucuya gönderilmez.

Uygulama yerel üniversite demosu içindir. Gerçek hasta verisiyle kullanılmamalıdır.

## 2. Özellikler

- Girişsiz görülebilen ana sayfa: bölümler, doktorlar, en yakın boş saatler ve girişten sonra korunan randevu araması
- Passkey ile hasta kaydı ve tek kullanımlık davetle doktor kaydı
- Kullanıcı adı veya parola istemeden Passkey ile giriş
- Passkey ekleme, yeniden adlandırma ve yeniden doğrulamayla kaldırma
- Randevu talebi, muayene türü, doktor onayı veya reddi, iptal, iki rol için saat değiştirme, tamamlama ve "Gelmedi" işareti
- Hasta için Genel bakış ekranı ve bölümdeki en erken boş saat önerisi
- Doktor için günlük program, aylık sayı ve ücret özeti ile haftalık grafik
- Yalnızca randevunun doktorunun gördüğü doktor notu ve hastanın o doktorla önceki randevuları
- Favori doktorlar, geçmiş randevudan tekrar randevu alma ve dolu gün için bekleme listesi
- Tamamlanan randevuya 1–5 puan, doktor kartında deneyim yılı ve kısa tanıtım
- Uygulama içi bildirimler, ertesi gün hatırlatması ve randevu ayrıntısında hareket geçmişi
- Passkey ve oturum sayılarını gösteren Hesap güvenliği kartı
- Görünen ad, e-posta ve 8 hazır avatar renginden birini değiştirme
- Randevulu günleri gösteren aylık mini takvim
- Kullanıcının kendi güvenlik geçmişi: kayıt, giriş, çıkış, profil ve Passkey işlemleri

## 3. Bilinen sınırlamalar

- Uygulama yalnızca yerel ve demo ortamında denendi. Üretim dağıtımı yapılmadı.
- Oturumlar ve challenge'lar sunucunun belleğinde tutulur. Sunucu yeniden başlayınca açık oturumlar kapanır, yarım kalan işlemler geçersiz olur.
- Kapatılan oturumun sonraki isteği reddedilir ve tarayıcı giriş sayfasına döner. O ana kadar ekrana yüklenmiş bilgiler, sayfa yeni bir istek yapana kadar görünmeye devam eder.
- Açık oturum listesindeki tarayıcı ve işletim sistemi, tarayıcının gönderdiği bilgiden tahmin edilir ve yanlış olabilir.
- Doktorların görünen adı, bölümü, deneyim yılı, ücreti ve en yakın boş saati ana sayfada giriş yapmadan görünür.
- Ana sayfadaki tarih listesi hafta sonlarını atlar, resmî tatilleri ayırmaz. Tatil seçilirse kapalı olduğu giriş sonrasında söylenir.
- Kayıt sınırı 15 dakikada 10 istektir. Bir kayıt 2 istek harcar; hatalı ve iptal edilen denemeler de sayılır.
- Hesap kurtarma yoktur. Tek Passkey'ini kaybeden kullanıcı hesabına giremez.
- E-posta sahipliği ve doktorun mesleki yeterliliği doğrulanmaz. Profilden değiştirilen e-posta da doğrulanmaz, yalnızca başka hesapta kullanılmadığı denetlenir.
- Avatar rengini yalnızca hesap sahibi görür. Diğer ekranlarda avatar rengi bölüme veya ada göre belirlenir.
- Klinik takvimi yalnızca hafta sonlarını ve yedi sabit resmî tatili kapatır. Tarihi her yıl değişen dinî bayramlar ve arife günleri takvimde yoktur, doktor bu günleri kendisi kapatabilir.
- Ödeme alınmaz ve kart bilgisi istenmez. "Ödendi" yalnızca doktorun koyduğu bir demo işaretidir. Yazdırılan fiş mali belge değildir.
- Bildirimler yalnızca uygulama içindedir. E-posta, SMS veya anlık bildirim gönderilmez. Açık sayfa listeyi 60 saniyede bir yeniler, randevu listesi ise Yenile düğmesiyle veya bir işlemden sonra güncellenir.
- Aylık ücret toplamları yalnızca tamamlanan randevulardan hesaplanır ve demo amaçlıdır, muhasebe kaydı değildir. Ücreti belirtilmemiş randevular toplama katılmaz, sayısı ayrıca yazılır.
- Bekleme listesi saat ayırmaz. Tamamen dolu günde yer açılınca listedeki herkese bir bildirim gider, saati ilk alan alır. Günde zaten boş saat varken açılan yeni saatler ayrıca bildirilmez.
- Doktor puanı kimin verdiğini uygulamada göremez. Puan, randevusuyla birlikte veritabanında durduğu için veritabanı dosyasına erişen kişi görebilir.
- Doktor tanıtımı doktorun kendi beyanıdır, doğrulanmaz. Kurgusal doktorların deneyim yılı ve tanıtımı uydurmadır.
- Doktor notu veritabanında şifrelenmeden durur. Veritabanı dosyasına erişen kişi okuyabilir, bu yüzden gerçek sağlık bilgisi yazılmamalıdır.
- Randevu hatırlatması için zamanlanmış görev yoktur. Hasta ertesi gün randevusu varken uygulamayı açarsa bir kez oluşur, açmazsa oluşmaz.
- "Gelmedi" işareti geri alınamaz. Doktor bir hastanın saat değişikliğini reddederse eski saat geri gelmez, ekran bunu işlemden önce söyler.
- Migration 011'den önceki randevu hareketleri kaydedilmemiştir ve ayrıntıda bu açıklanır. Süresi dolan talep hareket veya bildirim üretmez.
- Otomatik kayıt testlerinde başarılı doğrulama sonucu taklit edilir. Tarayıcı akışları ayrıca Chromium'da sanal doğrulayıcıyla denendi. Bunlar gerçek cihaz testi değildir.
- Android Chrome ile kayıt (Aşama 2) ve Chrome ile Bitwarden girişi (Aşama 3 ve 4) o günkü sürümlerde elle denendi. Randevu talebi ve onayı içeren sürüm 25 Aralık 2026'da Chrome'da gerçek Bitwarden ile denendi. Doktor takvimini, oturum yönetimini, muayene ücretini, bildirimleri, doktor panelini, hasta kolaylıklarını, yeni randevu kurallarını, yeni görünümü ve profil düzenlemeyi içeren güncel sürüm gerçek Bitwarden, fiziksel cihaz veya ekran okuyucuyla denenmedi. Safari uygulamasında hiç denenmedi.

## 4. Kullanılan teknolojiler

- Node.js 22+, Express 5 ve ES Modules
- HTML, CSS ve tarayıcı JavaScript'i
- SQLite ve `better-sqlite3`
- `@simplewebauthn/server` ve `@simplewebauthn/browser` 14.2.0
- `express-session`, Helmet, dotenv ve express-rate-limit
- Node.js test runner ve Supertest

## 5. Sistem mimarisi

Tarayıcı aynı kaynaktaki Express API'siyle konuşur. Rotalar Origin, CSRF, hız sınırı ve rol denetimini yapar, servisler iş kurallarını uygular, repository'ler SQLite'a parametreli sorgularla erişir. Ayrıntılar [mimari belgesindedir](docs/ARCHITECTURE.md).

## 6. Klasör yapısı

```text
public/                         HTML, CSS, JS, görseller ve WebAuthn tarayıcı paketi
scripts/demo-doctor.js          Doktor davet kodu üretir
scripts/demo-seed.js            Kurgusal demo doktorlarını ekler
scripts/demo-visits.js          Sunum için kurgusal hasta ve randevuları ekler, siler
server.js                       Başlatma, migration ve kapanış
src/config/                     Ortam ve WebAuthn yapılandırması
src/controllers/                Kayıt ve giriş kontrolcüleri
src/database/migrations/        SQL migration'ları (001–015)
src/database/repositories/      Parametreli veri erişimi
src/middleware/                 Origin, yetki, hız sınırı ve hata middleware'leri
src/routes/                     API rotaları
src/services/                   Kayıt, giriş, challenge, Passkey ve randevu kuralları
src/utils/                      Kayıt girdisi doğrulama
tests/                          Otomatik testler
docs/                           Proje belgeleri
data/                           Yerel SQLite veritabanı (Git dışı)
```

## 7. Gereksinimler

- Git
- Node.js 22 veya üzeri ve npm
- `SESSION_SECRET` üretmek için `openssl`
- Güncel masaüstü Chrome (demo için önerilen tarayıcı)
- Bitwarden gibi bir Passkey sağlayıcısı, cihazın yerleşik doğrulayıcısı veya güvenlik anahtarı

## 8. Kurulum

Bütün komutları proje klasöründe çalıştırın. `.env` dosyası komutun çalıştırıldığı klasörden okunur.

```sh
git clone https://github.com/smelekyilmaz/passkey-health.git
cd passkey-health
npm ci
cp .env.example .env
openssl rand -base64 48
```

Son komutun çıktısını `.env` içindeki `SESSION_SECRET=` satırının sonuna yapıştırın. `.env` dosyasını paylaşmayın ve Git'e eklemeyin.

## 9. Ortam değişkenleri

| Değişken | Yerel değer | Açıklama |
| --- | --- | --- |
| `SESSION_SECRET` | Üretilmeli | Oturum cookie'sini imzalar, en az 32 bayt. Eksikse uygulama ve testler başlamaz |
| `PORT` | `3000` | Değişirse `EXPECTED_ORIGIN` içindeki port da değişmelidir, yoksa kayıt ve giriş 403 alır |
| `HOST` | `localhost` | Sunucunun dinlediği adres |
| `EXPECTED_ORIGIN` | `http://localhost:3000` | Kabul edilen tam site adresi |
| `RP_ID` | `localhost` | Passkey'in bağlı olduğu alan adı |
| `RP_NAME` | `Passkey Health` | Passkey penceresinde görünen ad |
| `DATABASE_PATH` | `./data/passkey.sqlite` | Göreli yol proje köküne göredir |
| `NODE_ENV` | `development` | `production` için `EXPECTED_ORIGIN` HTTPS olmalıdır |
| `TRUST_PROXY` | Tanımsız | Yalnızca tam olarak bir güvenilen HTTPS proxy varsa `1` |

Sunum için ayrı veritabanı kullanmak isterseniz `DATABASE_PATH=./data/demo.sqlite` yazın. Bu dosya da Git dışında kalır.

## 10. Veritabanı

```sh
npm run db:migrate
```

Komut veritabanını oluşturur ve bekleyen migration'ları uygular; güncel sürümde "15 migration" yazar. `npm start` da açılışta bekleyen migration'ları kendiliğinden uygular. İçinde veri olan bir veritabanını güncellemeden önce [yedek alın](docs/DATABASE.md#yedek-alma).

## 11. Uygulamayı çalıştırma

```sh
npm start
```

Chrome'da <http://localhost:3000> adresini açın. `127.0.0.1` kullanmayın, Passkey `localhost` alan adına bağlıdır. Sunucuyu `Ctrl+C` ile kapatın.

Geliştirme sırasında dosya değişince yeniden başlatmak için `npm start` yerine `npm run dev` kullanın.

## 12. Testleri çalıştırma

```sh
npm test
npm audit
```

Testler `.env` içindeki `SESSION_SECRET` değerini kullanır. Veritabanı olarak bellek veya geçici dosya açılır, yerel veritabanına yazılmaz. 26 Aralık 2026'da 308/308 test geçti. Ayrıntılar [test planındadır](docs/TEST_PLAN.md).

## 13. WebAuthn kayıt akışı

1. Kullanıcı kayıt formunu gönderir.
2. `POST /api/auth/register/options` girdileri doğrular ve geçici kayıt durumuyla seçenekleri üretir. Doktor kaydı `POST /api/auth/register/doctor/options` kullanır ve ayrıca ad soyad, uzmanlık ve davet kodu ister.
3. Browser paketi `startRegistration({ optionsJSON })` çağrısıyla WebAuthn ceremony'yi başlatır.
4. Kullanıcı tarayıcı/authenticator ekranındaki adımı kendisi onaylar.
5. `POST /api/auth/register/verify`, challenge, origin, RP ID ve kullanıcı doğrulamasını kontrol eder. `attestation: none` kullanıldığı için cihaz modeli kanıtlanmaz; anahtarın imzası her girişte doğrulanır.
6. Başarıda user, Passkey ve `REGISTER_SUCCESS` tek transaction'da saklanır.

Ayrıntılar ve manuel test adımları [PASSKEY_REGISTRATION.md](docs/PASSKEY_REGISTRATION.md) içindedir.

## 14. WebAuthn authentication akışı

1. Kullanıcı `/login.html` üzerinden Passkey ile giriş ister.
2. `POST /api/auth/login/options` discoverable credential options ve 5 dakikalık challenge üretir.
3. Browser `startAuthentication({ optionsJSON })` ile kayıtlı Passkey'i seçer.
4. `POST /api/auth/login/verify` credential, userHandle, challenge, origin, RP ID, imza ve UV doğrular.
5. Başarıda counter/last-used/last-login ve LOGIN_SUCCESS atomik güncellenir; session regeneration sonrası authenticated session oluşur.
6. `GET /api/auth/session` yalnızca authenticated boolean döndürür.

Ayrıntılar [AUTHENTICATION.md](docs/AUTHENTICATION.md) içindedir.

## 15. Güvenlik yaklaşımı

- Genel kayıt ve giriş challenge'ları 5 dakikalık, session-bound ve tek kullanımlıktır.
- Kayıt ve giriş istekleri JSON biçimi, Origin ve hız sınırı denetiminden geçer; doğrulama adımı ayrıca CSRF token ister.
- Hız sınırları IP başına 15 dakika içindir ve sunucu yeniden başlayınca sıfırlanır:

  | İşlem | Sınır |
  | --- | --- |
  | Kayıt (hasta ve doktor, başlatma ve doğrulama birlikte) | 10 istek |
  | Giriş başlatma | 40 istek |
  | Giriş doğrulama | 10 başarısız istek, başarılı girişler sayılmaz |
  | Passkey ekleme, adlandırma ve kaldırma istekleri | 60 istek |

- Session cookie `HttpOnly`, `SameSite=Strict`; production'da `Secure` olur.
- SQL prepared statement kullanılır; registration yanıtı credential/public key içermez.
- `.env`, SQLite, WAL/SHM, log ve private-key uzantıları ignore edilir.
- Parola, private key veya biyometrik veri tutulmaz. E-posta doğrulanmış kabul edilmez.

## 16. Geliştirme durumu

Aşama 0–8 ve 8C tamamlandı. Aşama 9–12 (son güvenlik kontrolleri, kabul testleri, teknik rapor, sunum) tamamlanmadı. Ayrıntılar [proje planında](docs/PROJECT_PLAN.md).

## 17. Belgeler

- [Proje planı](docs/PROJECT_PLAN.md)
- [Mimari](docs/ARCHITECTURE.md)
- [Veritabanı](docs/DATABASE.md)
- [Passkey ile kayıt](docs/PASSKEY_REGISTRATION.md)
- [Passkey ile giriş](docs/AUTHENTICATION.md)
- [Test planı](docs/TEST_PLAN.md)
- [Aşama 8 güvenlik incelemesi](docs/FINAL_SECURITY_REVIEW.md)
- [Aşama 7B görsel incelemesi](docs/UI_7B.md)
- [Değişiklik günlüğü](CHANGELOG.md)

## Oturum ve roller

Girişten sonra `/account.html` açılır. Sayfa kişisel bilgileri yalnızca korumalı API üzerinden alır. `src/config/env.js` içindeki `sessionIdleMs` 30 dakika, `sessionAbsoluteMs` 8 saattir. API etkinliği hareketsizlik süresini yeniler. Süresi geçen kayıtlar dakikada bir temizlenir. Oturumlar bellekte tutulduğu için üretime uygun değildir.

- `GET /api/health` uygulamanın çalıştığını bildirir, oturum istemez.
- `GET /api/auth/session` anonim kullanıcı için de 200 ve authenticated=false döndürür.
- `GET /api/auth/profile` oturumdaki kullanıcının profilini, güncel rolünü ve yazma istekleri için CSRF token'ını sağlar.
- `PATCH /api/auth/profile` yalnızca oturumdaki kullanıcının görünen adını, e-postasını ve avatar rengini değiştirir. Gövdede tam olarak `displayName`, `email` ve `avatarColor` bulunur; rol, kullanıcı adı, uzmanlık veya kullanıcı numarası gönderilirse istek 400 ile reddedilir. Ad ve e-posta kuralları kayıttakiyle aynıdır, doktorun adı boş olamaz. Kullanılan e-posta 409 döner. Aynı origin ve `X-CSRF-Token` gerekir, sınır 15 dakikada 30 istektir. Değişiklik hesap hareketlerine değerler yazılmadan eklenir.
- `GET /api/auth/patient` ve `GET /api/auth/doctor` yalnızca ilgili role açıktır. Oturum yoksa 401, rol uyuşmazsa 403 döner.
- `GET /api/auth/sessions` hesabın açık oturumlarını döndürür: ayrı bir tanımlayıcı, tahmini tarayıcı ve işletim sistemi, giriş zamanı, son etkinlik ve mevcut oturum işareti. Gerçek oturum kimliği, IP adresi ve ham User-Agent dönmez.
- `DELETE /api/auth/sessions/:id` hesabın başka bir oturumunu, `DELETE /api/auth/sessions` mevcut oturum dışındaki hepsini kapatır. İkisi de aynı origin ve `X-CSRF-Token` gerektirir.
- `POST /api/auth/logout` aynı origin ve `X-CSRF-Token` gerektirir. Başarıda sunucu oturumu ve cookie silinir, güvenlik geçmişine çıkış olayı yazılır ve 204 döner.

### Açık oturumlar

**Ayarlar → Giriş ve güvenlik** ekranındaki **Açık oturumlar** bölümünden tek bir oturum veya diğer oturumların tamamı kapatılabilir. Bir Passkey kaldırılınca onunla açılmış diğer oturumlar hemen sonlanır. Kaldırmayı yapan oturum açık kalır. Kapatılan oturum sonraki isteğinde 401 ve `SESSION_CLOSED` kodu alır, giriş sayfası nedeni açıklar. Süresi dolan oturumda da açıklama görünür. İşlemler güvenlik geçmişine yazılır.

## Kurgusal demo doktorları

`npm run demo:seed` komutu 12 bölümde 36 doktor ekler. Doktorların tamamı kurgusaldır, gerçek kişi veya kurumları temsil etmez. Sunucu bu veriyi kendiliğinden eklemez.

- Komut yalnızca yerel geliştirme ortamında çalışır, üretim ortamında yazmadan durur.
- Kayıtlar tek transaction içinde eklenir. Komut yeniden çalışınca kopya oluşmaz, mevcut kullanıcı, Passkey ve randevular değişmez.
- Bu hesapların Passkey'i ve parolası yoktur. Bu hesaplarla giriş yapılamaz.
- Giriş yapamadıkları için randevu taleplerini otomatik onaylarlar. Komut bu ayarı yalnızca kendi eklediği doktorlarda açar. Diğer doktorlar talepleri elle onaylar.
- Komut kendi doktorlarına kurgusal muayene ücreti de yazar. Daha önce yazılmış ücreti ve diğer doktorların ücretini değiştirmez.
- 010 migration’ından önce eklenmiş kurgusal doktorlar için migration’dan sonra komutu bir kez daha çalıştırın.
- Veritabanı yoksa önce `npm run db:migrate` çalıştırın.

Komuttan önce `data/passkey.sqlite` dosyasının yedeğini alın.

## Sunum için örnek veri

`npm run demo:visits` komutu bir doktor hesabına sunumda gösterilecek örnek hastalar ve randevular ekler. **Bu hastaların, randevuların, ödeme işaretlerinin ve puanların tamamı kurgusaldır.** Gerçek kişileri, muayeneleri veya hasta görüşlerini göstermez.

```sh
npm run demo:visits -- <doktor kullanıcı adı>
npm run demo:visits:clean
```

- Komuttan önce doktor hesabıyla muayene ücretini girin ve `data/passkey.sqlite` dosyasının yedeğini alın. Ücret boşsa komut yazmadan durur.
- 5 hasta eklenir. Passkey'leri olmadığı için bu hesaplarla giriş yapılamaz. E-postaları `example.test` alan adındadır.
- Son 6 haftaya 14 tamamlanmış, 2 iptal, 1 ret ve 1 gelmedi kaydı yazılır. Muayene türü de yazılır, öğle arasına randevu konmaz. Tamamlananların 10'u ödenmiş, 4'ü ödeme bekler, 5'inde puan vardır. Bu tarihler doktor hesabının açılışından eski olabilir.
- Sonraki iş gününe 4, izleyen iş günlerine 4 planlanmış randevu ve 3 onay bekleyen talep yazılır. Tarihler komutun çalıştığı güne göre hesaplanır. 09.00 veya 09.30 dolu ya da kapalıysa sonraki boş saat kullanılır.
- Kurgusal puanlar doktorun ortalamasına katılır. Temizleme komutu onları da siler.
- Komut yeniden çalışınca kopya oluşmaz. Tarihleri yenilemek için önce temizleme komutunu çalıştırın.
- Temizleme yalnızca bu 5 hastayı ve onlara ait kayıtları siler. Sunumda bu randevulara yazılan notlar da silinir.
- Doktorun profili ve gerçek kullanıcıların kayıtları değişmez. Komutlar talepleri elle onaylayan doktor hesabı içindir, üretim ortamında çalışmaz ve sunucu açılırken kendiliğinden başlamaz.

## Doktor davet kodu

1. Proje kökünde sunucuyu `npm start` ile çalıştırın. Açık bir hasta oturumunuz varsa çıkış yapın.
2. İkinci bir terminalde, aynı proje klasöründe aşağıdaki komutu çalıştırın. Komut argüman almaz.

   ```sh
   node scripts/demo-doctor.js
   ```

3. Terminalde gösterilen tek kullanımlık kodu kopyalayın. Kod 30 dakika geçerlidir. Ekran paylaşımında göstermeyin, sohbete veya loglara yapıştırmayın. Komut yalnızca yerel geliştirme terminalinde çalışır ve mevcut hesapların rolünü değiştirmez.
4. [Yeni hesap oluştur](http://localhost:3000/register.html) ekranında **Doktor kaydı** seçin. Yeni kullanıcı adı, e-posta, ad soyad, uzmanlık, davet kodu ve Passkey adını girin. Demo için kurgusal bilgiler kullanın.
5. **Passkey ile kayıt ol** düğmesini seçin. Passkey sağlayıcınızda doktor için ayrı bir kayıt oluşturun, hastanın Passkey'inin üzerine yazmayın. Başarı mesajı sonrasında **Giriş yapın** bağlantısından doktorun Passkey'ini seçin.
6. Doktorun **Randevular** ekranını kontrol edin. Çıkış yapıp hasta Passkey'iyle oturum açın. **Randevu al** ekranında **Yenile** ile uzmanlık ve doktor listesini güncelleyin. Uygun bir saatte randevu oluşturun. Doktor hesabıyla randevuyu görüntüleyin. Tamamlama yalnızca başlangıç saatinden itibaren mümkündür.

Başarısız veya iptal edilen WebAuthn işleminde geçerli kod yeniden girilebilir. Kullanılmış veya süresi dolmuşsa yeni kod üretin. Davet, kodu elinde bulundurana tek doktor kaydı hakkı verir. E-posta sahipliği ve mesleki yeterlilik doğrulanmaz. Bu akış yerel demo içindir.

## Geçiş anahtarları

Girişten sonra **Ayarlar → Giriş ve güvenlik** bölümünde ad, oluşturma ve son kullanım tarihi, cihaz türü ve yedekleme durumu görünür. Senkronize edilebilir bir anahtar birden fazla fiziksel cihazda kullanılabilir. Bilinmeyen durumlar ayrıca belirtilir.

1. Yeni Passkey eklemek için ad girin ve mevcut anahtarınızla doğrulayın. 60 saniye içinde kayda devam edip farklı bir sağlayıcı veya güvenlik anahtarı seçin. Yeni kayıt mevcut hesabın WebAuthn kullanıcı kimliğini kullanır.
2. Adı düzenleyip **İsim değiştir** düğmesine basın. Bu ad yalnızca uygulamadaki kaydı değiştirir.
3. **Kaldır** seçeneğini onaylayıp yeniden doğrulayın. Son anahtar kaldırılamaz. Sunucudan kaldırılan kayıtla yeni giriş yapılamaz ve onunla açılmış diğer oturumlar kapanır. Sağlayıcıdaki kopya otomatik silinmez.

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

## Hasta ve doktor panelleri

Yalnızca kurgusal demo hesapları kullanın. Genel kayıt hasta hesabı açar. Doktor listesi boşsa [doktor davet kodu](#doktor-davet-kodu) adımlarını uygulayın. Uzmanlık doktor kayıt formunda girilir.

- Hasta, **Randevu al** ekranında bölüm, doktor, gün ve saat seçer, özeti kontrol edip talebini gönderir. Doktor elle onaylıyorsa talep "Onay bekliyor" durumunda kalır. Bölüm ve doktor adıyla arama yapabilir. Doktor kartında en yakın uygun saat görünür. **Randevularım** ekranında yaklaşan ve geçmiş kayıtlarını ayrı sekmelerde görür, geçmişi duruma göre süzer. İsterse en fazla 200 karakterlik bir randevu nedeni yazar. Nedeni yalnızca o hasta ve o doktor görür. Demoda gerçek sağlık bilgisi yazmayın. Muayene türünü (İlk muayene veya Kontrol) seçmesi zorunludur, türü iki taraf da görür. Eski randevularda "Belirtilmedi" yazar.
- Hasta girişinde **Genel bakış** açılır: en yakın randevu, yaklaşan, bekleyen ve tamamlanan sayıları, bekleyen talepler, favori doktorlar ve aylık mini takvim. Sayı kartları ilgili listeyi süzülmüş açar. Takvimde güne tıklayınca o günün randevuları görünür, iptal ve ret kayıtları sayılmaz. Bölüm seçilince o bölümdeki en erken boş saat, doktorların üstünde ayrı bir seçenek olarak görünür.
- Hasta, başlamamış randevusunu iptal edebilir, bekleyen veya planlanmış randevusunu aynı doktorun boş bir saatine taşıyabilir. Doktor elle onaylıyorsa randevu yeniden "Onay bekliyor" olur. İşlem başarısız olursa eski randevu değişmez.
- Doktor, **Randevular** ekranında tamamlanmayı bekleyen, bugünkü, sonraki günlerdeki ve geçmiş randevularını görür. Başlangıç saati gelmiş planlı kayıtlarını tamamlandı veya "Gelmedi" olarak işaretler. Gelmedi kaydı puanlanamaz, ücret toplamına girmez ve aylık özette ayrı sayılır. En üstteki **Onay bekleyenler** bölümünde talepleri onaylar veya reddeder. Başlamamış randevusunu iptal edebilir veya boş bir saate taşıyabilir. Ret ve iptalde isteğe bağlı kısa bir neden yazabilir, hasta bu nedeni görür. İki rolde de **Yenile** düğmesi güncel durumu getirir.
- Doktor, **Takvim** ekranında randevularını günlük veya haftalık görür, mobilde günlük görünüm kullanılır. Randevuya tıklayınca ayrıntı ve o durumda geçerli işlemler açılır. Boş bir saati veya günün kalan saatlerini kapatıp yeniden açabilir. Bekleyen veya planlanan randevusu olan saat ve gün kapatılamaz.
- Doktor muayene ücretini **Ayarlar → Profil** ekranında 0 ile 100.000 TL arasında tam sayı olarak belirler veya boş bırakır. Ücret doktor kartında ve onay adımında görünür. Talep gönderilirken geçerli ücret randevuya kaydedilir, sonraki değişiklik eski randevuları etkilemez. Hastanın gördüğü ücret bu sırada değiştiyse talep gönderilmez ve yeni ücret gösterilir.
- Randevuya tıklayınca ayrıntı açılır. Ayrıntıyı yalnızca randevunun hastası ve doktoru görür. **Yazdır** sade bir fiş hazırlar, fişte nedenler yer almaz. **Takvime ekle**, planlanmış randevu için klinik adı, doktor, bölüm, tarih ve saati içeren bir `.ics` dosyası indirir.
- Doktor, tamamlanmış ve ücreti 0’dan büyük randevuyu "Ödendi" olarak işaretler ve geri alabilir. Diğer durumda "Klinikte ödenecek" yazar. Ücretsiz, ücreti belirtilmemiş, iptal edilmiş ve reddedilmiş randevuda ödeme durumu gösterilmez.
- Klinik cumartesi, pazar, 1 Ocak, 23 Nisan, 1 Mayıs, 19 Mayıs, 15 Temmuz, 30 Ağustos ve 29 Ekim'de kapalıdır. Randevu en fazla 60 gün sonrasına alınabilir. Bu kurallar randevu alma, onaylama, saat değiştirme ve en yakın saat hesabında sunucuda uygulanır. Kapalı günler nedeniyle birlikte görünür ve seçilemez. Kurallardan önce alınmış randevular silinmez, iptal edilebilir ve tamamlanabilir.
- Klinik açık günlerde Türkiye saatiyle 09.00–17.00 arasında 30 dakikalık aralıklar sunar. Son başlangıç 16.30’dur. 12.00–13.00 öğle arasıdır, bu saatlere randevu alınamaz, taşınamaz ve talep onaylanamaz. Kuraldan önce alınmış randevular korunur. Bekleyen talep de saati dolu tutar. Ret, iptal ve geri çekmede saat tekrar açılır. Hastanın aynı başlangıç saatinde yalnızca bir bekleyen veya planlanmış randevusu olabilir. Saati geçen bekleyen talep "Süresi doldu" olarak Geçmiş sekmesinde görünür ve onaylanamaz. Kayıtlar silinmez. Hasta veya doktor adına başka bir kullanıcı işlem yapamaz.

### Randevu API’si

Tüm uçlar doğrulanmış oturum gerektirir. Yazma istekleri aynı origin üzerinden JSON ve profil yanıtındaki CSRF değerini taşıyan `X-CSRF-Token` başlığıyla gönderilir. Kimlik oturumdan ve rol güncel kullanıcı kaydından alınır.

| Yöntem ve yol | Rol | İşlem |
| --- | --- | --- |
| GET /api/appointments | Hasta, doktor | Kendi kayıtları ve sunucu zamanı |
| GET /api/appointments/doctors | Hasta | Doktor adı, ID, uzmanlık, muayene ücreti (`fee`), en yakın uygun saat (`nextSlot`) ve klinik tarihi |
| GET /api/appointments/availability | Hasta | `doctorId` ve `date=YYYY-MM-DD` için boş saatler (`slots`), günün bütün saatleri (`allSlots`), doktorun kapattığı saatler (`closedSlots`), günün kapalı olma nedeni (`closed`) ve 60 günlük liste (`days`) |
| POST /api/appointments | Hasta | Sayısal `doctorId` ve listeden seçilen UTC milisaniye `startsAt`, zorunlu `visitType` (`first` veya `control`), isteğe bağlı `visitReason` ve hastanın gördüğü ücret `expectedFee` ile talep. Kaydedilen ücret veritabanından okunur, fark varsa 409 ve `FEE_CHANGED` döner. Yanıttaki `status`, `pending` veya `scheduled` olur |
| PATCH /api/appointments/:id/withdraw | Hasta | Boş JSON nesnesiyle talebi geri çekme |
| PATCH /api/appointments/:id/cancel | Hasta, doktor | Planlanmış randevuyu iptal. Doktor isteğe bağlı `reason` gönderebilir |
| PATCH /api/appointments/:id/approve | Doktor | Boş JSON nesnesiyle onay |
| PATCH /api/appointments/:id/reject | Doktor | İsteğe bağlı `reason` ile ret |
| GET /api/appointments/:id/availability | Hasta, doktor | `date` için taşınabilecek saatler, yanıt hasta uygunluğuyla aynı biçimdedir |
| PATCH /api/appointments/:id/reschedule | Hasta, doktor | Mevcut saat `from` ve yeni saat `startsAt` ile kendi randevusunu taşıma |
| PATCH /api/appointments/:id/complete | Doktor | Boş JSON nesnesiyle tamamlama |
| PATCH /api/appointments/:id/no-show | Doktor | Boş JSON nesnesiyle "Gelmedi" işareti |
| GET /api/patient/overview | Hasta | Genel bakış: ad, en yakın randevu, sayılar ve favoriler |
| GET /api/auth/security | Hasta, doktor | Kendi Passkey sayısı, diğer açık oturum sayısı ve son giriş |
| GET /api/appointments/:id | Hasta, doktor | Kendi randevusunun ayrıntısı |
| GET /api/appointments/:id/calendar.ics | Hasta, doktor | Kendi planlanmış ve başlamamış randevusunun takvim dosyası |
| PATCH /api/appointments/:id/pay | Doktor | Tamamlanmış ve ücretli randevuyu ödendi olarak işaretleme |
| PATCH /api/appointments/:id/unpay | Doktor | Ödendi işaretini geri alma |
| PATCH /api/appointments/fee | Doktor | Kendi ücretini `fee` ile değiştirme, `null` belirtilmedi demektir |
| GET /api/appointments/calendar | Doktor | `from=YYYY-MM-DD` ve `days=1` veya `7` için kendi takviminin kapalı gün ve saatleri |
| PATCH /api/appointments/calendar/close | Doktor | Tek saat için `startsAt`, günün kalan saatleri için `date` ile kapatma |
| PATCH /api/appointments/calendar/open | Doktor | Aynı alanlarla yeniden açma |

`reason` ve `visitReason` en fazla 200 karakterlik tek satır metindir. İkisi de güvenlik geçmişine ve sunucu günlüğüne yazılmaz.

#### Durum geçişleri

| Durum | İşlem | Kim | Koşul | Yeni durum |
| --- | --- | --- | --- | --- |
| `pending` | `approve` | Doktor | Saat gelmemiş, gün ve saat açık, 60 gün içinde | `scheduled` |
| `pending` | `reject` | Doktor | Saat gelmemiş | `rejected` |
| `pending` | `withdraw` | Hasta | Saat gelmemiş | `cancelled` |
| `scheduled` | `cancel` | Hasta veya doktor | Başlamamış | `cancelled` |
| `scheduled` | `reschedule` | Doktor | Başlamamış, yeni saat boş ve açık | `scheduled` |
| `pending`, `scheduled` | `reschedule` | Hasta | Başlamamış, yeni saat boş ve açık | Doktor elle onaylıyorsa `pending`, otomatikse `scheduled` |
| `scheduled` | `complete` | Doktor | Başlamış | `completed` |
| `scheduled` | `no-show` | Doktor | Başlamış | `no_show` |

Tablonun dışındaki geçişler 409 döndürür. İşlemler isteğe bağlı `from` ile ekranda görülen saati taşır, randevu o sırada taşındıysa 409 döner. Eş zamanlı isteklerden yalnızca biri kaydı değiştirir.

`GET /api/departments` giriş gerektirmez ve yalnızca bölüm adlarını döndürür. Ana sayfa bu ucu kullanır.

`GET /api/doctors` de giriş gerektirmez ve salt okunurdur. Her doktor için yalnızca `id`, `name`, `specialty`, `experienceYears`, `fee` ve `nextSlot` döner. Görünen adı olmayan doktorun kullanıcı adı yerine "Doktor" yazılır. Aynı IP adresinden dakikada en fazla 60 istek kabul edilir, fazlası 429 döner. Doktor ve bölüm sayısı sorgu sayısını artırmaz.

Ana sayfadaki bölüm, doktor ve gün seçimi `/account.html?bolum=…&doktor=…&tarih=…` adresiyle taşınır. Giriş yoksa giriş ekranı açılır ve seçim girişten sonra uygulanır. Değerler `public/js/choice.js` içinde doğrulanır, bilinmeyen doktor ve bölüm yok sayılır, doktor hesabında seçim kullanılmaz. Girişten sonra açılacak sayfa adresten okunmaz, bu yüzden başka bir siteye yönlendirme yapılamaz.

Randevu uçlarında oturumsuz erişim 401, yetersiz rol veya güvenlik doğrulaması 403, bulunamayan ya da başka hesaba ait kayıt 404, geçersiz girdi 400, çakışma veya geçersiz durum geçişi 409 döndürür.

## Hesap menüsü ve güvenlik geçmişi

Hasta menüsünde Genel bakış, Randevu al, Randevularım ve Ayarlar, doktor menüsünde Özet, Takvim, Randevular ve Ayarlar bulunur. Menü üst çubuktadır, dar ekranda düğmeyle açılır. Ada tıklayınca Profilim, Ayarlar ve Çıkış yap görünür. Profil bölümünde kaydedilmemiş değişiklik varken ayrılmak istenirse uyarı çıkar. Ayarlar; Profil, Giriş ve güvenlik ile Hesap hareketleri bölümlerinden oluşur. Giriş ve güvenlik bölümünün başındaki **Hesap güvenliği** kartı Passkey sayısını, yedek Passkey olup olmadığını, diğer açık oturum sayısını ve son girişi gösterir. Yeni oturum açılınca ve yeni Passkey eklenince hesap sahibine uygulama içi bildirim gider. Güvenlik geçmişi Hesap hareketleri bölümündedir. Eski `#panel`, `#passkeys` ve `#history` bağlantıları ilgili bölüme yönlenir. Görseller ve ikonlar yerel SVG dosyalarıdır.

`GET /api/auth/security-events` yalnızca geçerli oturuma bağlı hesaba ait en yeni 50 kaydı döndürür. Yanıtın `events` dizisinde her kayıt yalnızca `eventType` ve UTC milisaniye cinsinden `createdAt` içerir. İstemci bu değerleri Türkçe açıklama ve Türkiye saatiyle gösterir. Kullanıcı seçimi sorgu parametrelerinden alınmaz. Yanıt önbelleğe alınmaz.

Görünüm yalnızca veritabanında hesaba bağlanan kayıtları gösterir. Anonim denemeler ve süresi dolarak kapanan oturumlar listelenmez. Geçmiş açıldığında ve Yenile düğmesi kullanıldığında liste yeniden alınır.
