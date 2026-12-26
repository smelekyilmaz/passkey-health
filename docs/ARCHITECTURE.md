# Mimari

Uygulama tek bir Node.js sürecinde çalışır. Aynı Express sunucusu hem arayüzü hem API'yi sunar, veriler yerel SQLite dosyasında tutulur.

## Bileşenler

```mermaid
flowchart TD
    B[Tarayıcı: HTML, CSS, JavaScript] -->|HTTP, JSON| A[Express: Helmet, 16 KB gövde sınırı]
    B <-->|WebAuthn API| K[Passkey sağlayıcısı]
    A --> S[Statik dosyalar: public/]
    A --> R[Rotalar: Origin, CSRF, hız sınırı, oturum, rol]
    R --> V[Servisler: kayıt, giriş, Passkey, randevu]
    V --> W[SimpleWebAuthn doğrulaması]
    V --> C[Bellekte challenge]
    R --> O[Bellekte oturum]
    V --> D[Repository'ler]
    D --> Q[(SQLite)]
```

| Katman | Sorumluluk | Dosyalar |
| --- | --- | --- |
| Başlatma | Veritabanı bağlantısı, migration, HTTP dinleyicisi, kapanış | `server.js`, `src/app.js` |
| Yapılandırma | Ortam değişkenleri, RP ID ve Origin | `src/config/` |
| Middleware | Origin, oturum, rol, hız sınırı, hata yanıtı | `src/middleware/` |
| Rotalar ve kontrolcüler | HTTP istekleri ve yanıtları | `src/routes/`, `src/controllers/` |
| Servisler | WebAuthn akışları ve randevu kuralları | `src/services/` |
| Veri erişimi | Parametreli sorgular ve migration'lar | `src/database/` |

`server.js`, bekleyen migration'lar uygulanmadan HTTP dinleyicisini açmaz. SIGINT ve SIGTERM sonrasında HTTP bağlantıları kapanınca veritabanı da kapatılır. Göreli `DATABASE_PATH` proje köküne göre çözülür; `.env` ise komutun çalıştırıldığı klasörden okunur.

## Ana akışlar

**Kayıt.** Sunucu girdileri ve doktor kaydında davet kodunu denetler, 5 dakikalık challenge üretir. Tarayıcı Passkey'i oluşturur. Doğrulama başarılıysa kullanıcı, Passkey, varsa davetin tüketilmesi ve kayıt olayı tek transaction içinde yazılır. Kayıt oturum açmaz. Bkz. [kayıt belgesi](PASSKEY_REGISTRATION.md).

**Giriş.** Kullanıcı adı istenmez. Sunucu challenge, Origin, RP ID, imza, kullanıcı doğrulaması ve sayacı denetler, sonra oturumu yeniler. Bkz. [giriş belgesi](AUTHENTICATION.md).

**Passkey yönetimi.** Ekleme ve kaldırma mevcut bir Passkey ile yeniden doğrulama ister. Doğrulama, işleme ve hedefe bağlı 60 saniyelik tek kullanımlık yetki verir. Son Passkey kaldırılamaz. Kaldırma tamamlanınca o Passkey ile açılmış diğer oturumlar aynı adımda kapatılır.

**Randevu.** Hasta kimliği oturumdan, rol veritabanından alınır. Aynı doktor ve saat ile aynı hasta ve saat için yalnızca bir bekleyen veya planlanmış randevu olabilir. İki kural da benzersiz indeksle korunur. Doktor talebi onaylar veya reddeder, kurgusal demo doktorları otomatik onaylar. Her durum geçişi, koşulu UPDATE içinde olan tek bir IMMEDIATE transaction’dır. Hafta sonu, sabit resmî tatil, 12.00–13.00 öğle arası ve 60 gün kuralları `src/services/clinicCalendar.js` içindedir. Randevu alma, onaylama, taşıma ve en yakın saat hesabı aynı kuralları kullanır. Doktorun kapattığı saatler `doctor_blocks` tablosundadır ve randevuyla aynı transaction düzeninde denetlenir. Muayene ücreti istemciden kabul edilmez. İstemcinin gönderdiği `expectedFee` yalnızca hastanın gördüğü ücretle güncel ücreti karşılaştırır. Ayrıntı ve `.ics` sorguları randevunun tarafı olmayan kullanıcıya 404 döner. Taşıma iki rolde aynı servis yöntemindedir. Hastanın taşıması, elle onaylayan doktorda durumu aynı UPDATE içinde `pending` yapar. İstemci işlemlerde ekranda gördüğü saati `from` ile gönderir, böylece doktor bu sırada taşınmış bir talebi görmeden onaylayamaz.

**Bildirimler ve hareketler.** Randevuyu değiştiren her işlem, hareketini ve karşı tarafın bildirimini aynı transaction içinde yazar. Yarışı kaybeden veya geri alınan işlem kayıt bırakmaz. `GET /api/notifications` en yeni 50 bildirimi ve okunmamış sayısını döner. `PATCH /api/notifications/:id/read` ve `/read-all` yalnızca oturum sahibinin bildirimlerini değiştirir, Origin ve CSRF denetiminden geçer. Tarayıcı listeyi sayfa açılınca, sekmeye dönünce ve sayfa görünürken 60 saniyede bir yeniler. Bu uç oturumu diğerleriyle aynı kurallarla doğrular, ardından oturum nesnesini bırakır. Böylece süre, son etkinlik ve cookie yenilenmez, terk edilmiş sayfa oturumu açık tutamaz. Ertesi gün hatırlatması zamanlanmış görevle değil, hasta bu ucu okuduğunda yazılır. Tekrarını tablodaki benzersizlik kuralı önler. Yeni oturum ve yeni Passkey bildirimi, güvenlik olayıyla aynı transaction içinde yalnızca hesap sahibine yazılır.

**Doktor paneli.** `/api/doctor` uçları yalnızca doktor rolüne açıktır, doktor kimliği oturumdan alınır. `GET /summary?month=YYYY-AA` günün programını, bekleyen talep sayısını, sıradaki randevuyu ve ay özetini döner. Ay ve hafta sınırları Türkiye saatine göredir, haftalar pazartesi başlar ve ayın dışındaki günleri kapsamaz. Ücret toplamlarına yalnızca tamamlanan randevular girer. "Gelmedi" kayıtları ayrı sayılır, ücrete ve grafiğe girmez. Haftalık grafik tamamlanan ve planlanan randevuları sayar. `GET /visits/:id` doktor notunu ve hastanın aynı doktorla önceki randevularını, `PATCH /visits/:id/note` notun yazılmasını ve silinmesini sağlar. Başka doktorun randevusunda ikisi de 404 döner. Ortak randevu uçları notu hiç okumaz.

**Hasta kolaylıkları.** `/api/patient` uçları yalnızca hasta rolüne açıktır ve oturumdaki hastanın kaydıyla sınırlıdır: `GET /overview`, `PUT` ve `DELETE /favorites/:doctorId`, `GET` ve `POST /waitlist`, `DELETE /waitlist/:id`, `GET /visits/:id`, `PUT /visits/:id/rating`. Bekleme listesine yalnızca açık, 60 gün içindeki ve boş saati olmayan güne girilir. İptal, ret, geri çekme, başka güne taşıma ve saat açma işlemleri, dolu günde yer açtıysa listedekilerin bildirimini aynı transaction içinde yazar. Doktorun sorguları puan tablosunu okumaz. Ortalama yalnızca hastanın doktor listesinde, en az 3 puanla döner. Doktor tanıtımı `PATCH /api/doctor/profile` ile değişir.

**Oturum yönetimi.** `src/services/sessionStore.js`, express-session belleğini genişletir ve her oturumun kullanıcısını, açıldığı credential'ı, tahmini tarayıcısını ve son etkinliğini tutar. Bu kaydı olmayan oturum, cookie'si geçerli olsa da reddedilir. Kapatmada kullanıcı verisi hemen silinir. Tarayıcıya nedeni bildirmek için yalnızca kapalı işareti kalır ve oturumun eski bitiş zamanında temizlenir. Doğrulama beklerken kapatılan oturum Passkey ekleyemez, giriş sürerken kaldırılan Passkey ile oturum açılmaz.

**Çıkış.** Oturum silinir ve sahibinin güvenlik geçmişine çıkış olayı yazılır. Olay yazılamazsa çıkış yine tamamlanır.

## Veri

Tablolar ve ilişkiler [veritabanı belgesindedir](DATABASE.md). Oturumlar, challenge'lar ve hız sınırı sayaçları veritabanında değil süreç belleğindedir. Sunucu yeniden başlayınca kaybolur ve birden fazla süreç arasında paylaşılmaz.

## Güven sınırları

- Tarayıcıdan gelen kullanıcı kimliği, rol ve sahiplik bilgisine güvenilmez.
- Origin ve RP ID istekten değil ortam yapılandırmasından alınır.
- Özel anahtar ve biyometrik veri sunucuya gönderilmez ve saklanmaz.
- Passkey kaydından fiziksel cihaz kimliği çıkarılmaz.
- `.env` ve veritabanı statik dosya klasörünün ve Git'in dışındadır.
- Yerel geliştirme `http://localhost` kullanır. CSP'deki `upgrade-insecure-requests` yalnızca yerel HTTP'de gönderilmez.

## Üretim için eksikler

Üretimde HTTPS, süreçler arasında paylaşılan ve süreli oturum, challenge ve hız sınırı deposu gerekir. Bunlar uygulanmadı. Uygulama yalnızca yerel demo için uygundur.
