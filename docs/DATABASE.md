# Veritabanı Mimarisi

## SQLite seçimi

SQLite, tek makineli dönem projesinde ayrı bir DB sunucusu gerektirmeden kalıcı ve ilişkisel depolama sağlar. `better-sqlite3`, Node.js 22 üzerinde native SQLite erişimi ile açık prepared statement ve transaction API'si sunar.

## Bağlantı ve dosya güvenliği

- Varsayılan dosya `data/passkey.sqlite`; göreli `DATABASE_PATH` proje köküne göre çözülür.
- Testler `:memory:` veya `os.tmpdir()` altındaki geçici dosya bağlantısını kullanır ve geliştirme DB'sine yazmaz.
- Her bağlantıda `foreign_keys=ON`, `busy_timeout=5000` ayarlanır.
- Dosya tabanlı DB'de WAL journal ve `synchronous=NORMAL` kullanılır. Bellek DB'sinde journal mode SQLite tarafından `memory` kalır.
- DB dosyası `0600`, yeni üst klasör `0700` izinleriyle oluşturulur.
- `public/` altındaki DB yolu reddedilir. `.gitignore`, SQLite ana dosyası, WAL/SHM/journal dosyaları, `.db` ve `.env` dosyalarını dışlar.
- Express yalnızca `public/` dizinini statik sunduğundan DB HTTP üzerinden indirilemez.

## Migration sistemi

`npm run db:migrate` ile `src/database/migrate.js` çalışır. Aynı runner sunucu açılışında da çağrılır ve HTTP listener'ı migration başarılı olduktan sonra başlatır. SQL migration dosyaları sürüm numaralı ve sıralıdır. `schema_migrations(version, name, applied_at)` tablosu migration kayıtlarını tutar. Metadata tablosunun kurulması, bekleyen SQL'lerin uygulanması ve uygulandı kayıtlarının yazılması `BEGIN IMMEDIATE` transaction'ında gerçekleşir; hata halinde işlem rollback edilir. Uygulanmış sürümler tekrar çalıştırılmaz. 003 migration’ı olay türü kısıtını genişletmek için security_events tablosunu aynı transaction içinde yeniden oluşturur. Kimlikleri, olayları, ilişkileri ve indeksi korur. 009 migration’ı aynı yöntemle üç oturum kapatma olayı ekler.

| Sürüm | İçerik |
|---|---|
| 001 | `users`, `passkeys`, `security_events` |
| 002 | Kullanıcı rolü |
| 003 | `PASSKEY_FAILED` olay türü |
| 004 | Uzmanlık ve `appointments` |
| 005 | `doctor_invites` |
| 006 | Hasta ve saat için benzersiz indeks |
| 007 | Doktor onay türü, `pending` ve `rejected` durumları, neden ve önceki saat |
| 008 | `doctor_blocks` ve randevu nedeni |
| 009 | Oturum kapatma olay türleri |
| 010 | Muayene ücreti ve ödeme işareti |
| 011 | `appointment_events` ve `notifications` |
| 012 | `doctor_notes` |
| 013 | Doktor tanıtımı, `favorites`, `waitlist`, `ratings` ve bekleme listesi bildirimi |
| 014 | "Gelmedi" durumu, muayene türü, hastanın saat değiştirmesi, hatırlatma ve hesap bildirimleri |

### Yedek alma

İçinde veri olan veritabanını güncellemeden önce sunucuyu kapatın ve proje klasöründe çalıştırın. Yedek hesap bilgisi içerir; paylaşmayın ve proje klasörünün dışında tutun.

```sh
mkdir -p ../passkey-yedek && chmod 700 ../passkey-yedek
Y="../passkey-yedek/passkey-$(date +%Y%m%d-%H%M%S).sqlite"
sqlite3 data/passkey.sqlite ".backup '$Y'"
sqlite3 "$Y" "PRAGMA integrity_check;"
```

Son komut `ok` yazmalıdır. Son değişiklikler ayrı `-wal` dosyasında durabileceği için ana dosyayı elle kopyalamak yeterli değildir.

## ER diyagramı

```mermaid
erDiagram
    USERS ||--o{ PASSKEYS : owns
    USERS ||--o{ APPOINTMENTS : patient
    USERS ||--o{ APPOINTMENTS : doctor
    USERS ||--o{ DOCTOR_BLOCKS : closes
    APPOINTMENTS ||--o{ APPOINTMENT_EVENTS : records
    APPOINTMENTS ||--o| DOCTOR_NOTES : has
    APPOINTMENTS ||--o| RATINGS : has
    USERS ||--o{ FAVORITES : patient_doctor
    USERS ||--o{ WAITLIST : patient_doctor
    APPOINTMENT_EVENTS ||--o| NOTIFICATIONS : notifies
    USERS ||--o{ NOTIFICATIONS : receives
    USERS o|--o{ SECURITY_EVENTS : relates_to

    USERS {
        INTEGER id PK
        TEXT webauthn_user_id UK
        TEXT username UK
        TEXT email UK
        TEXT display_name
        TEXT role
        TEXT specialty
        TEXT approval_mode
        INTEGER consultation_fee
        INTEGER experience_years
        TEXT bio
        INTEGER created_at
        INTEGER updated_at
        INTEGER last_login_at
    }
    APPOINTMENTS {
        INTEGER id PK
        INTEGER patient_id FK
        INTEGER doctor_id FK
        INTEGER starts_at
        TEXT status
        INTEGER created_at
        INTEGER updated_at
        INTEGER previous_starts_at
        TEXT closed_by
        TEXT reason
        TEXT visit_reason
        INTEGER fee
        INTEGER paid_at
        TEXT visit_type
    }
    APPOINTMENT_EVENTS {
        INTEGER id PK
        INTEGER appointment_id FK
        TEXT event_type
        TEXT actor
        INTEGER starts_at
        INTEGER previous_starts_at
        INTEGER created_at
    }
    NOTIFICATIONS {
        INTEGER id PK
        INTEGER user_id FK
        INTEGER event_id FK, UK
        INTEGER doctor_id FK
        TEXT open_date
        INTEGER created_at
        INTEGER read_at
        INTEGER appointment_id FK
        INTEGER starts_at
        INTEGER security_event_id FK, UK
    }
    RATINGS {
        INTEGER appointment_id PK, FK
        INTEGER score
        INTEGER updated_at
    }
    FAVORITES {
        INTEGER patient_id PK, FK
        INTEGER doctor_id PK, FK
    }
    WAITLIST {
        INTEGER id PK
        INTEGER patient_id FK
        INTEGER doctor_id FK
        TEXT date
        INTEGER created_at
    }
    DOCTOR_NOTES {
        INTEGER appointment_id PK, FK
        TEXT note
        INTEGER updated_at
    }
    DOCTOR_BLOCKS {
        INTEGER doctor_id PK, FK
        INTEGER starts_at PK
        INTEGER created_at
    }
    PASSKEYS {
        INTEGER id PK
        INTEGER user_id FK
        TEXT credential_id UK
        BLOB public_key
        INTEGER counter
        TEXT name
        TEXT transports
        TEXT device_type
        INTEGER backed_up
        TEXT aaguid
        INTEGER created_at
        INTEGER updated_at
        INTEGER last_used_at
    }
    SECURITY_EVENTS {
        INTEGER id PK
        INTEGER user_id FK
        TEXT event_type
        INTEGER success
        INTEGER created_at
    }
    DOCTOR_INVITES {
        BLOB digest PK
        INTEGER expires_at
        INTEGER used_at
    }
    SCHEMA_MIGRATIONS {
        INTEGER version PK
        TEXT name UK
        INTEGER applied_at
    }
```

`schema_migrations` migration metadata tablosudur. `schema_migrations` ve `doctor_invites` kullanıcı tablolarına foreign key ile bağlı değildir. Kullanıcı silinince Passkey'ler `ON DELETE CASCADE`, güvenlik olaylarının `user_id` alanı `ON DELETE SET NULL` ile korunur.

## Tablolar ve kısıtlar

### `users`

| Sütun | Tip | Kısıt ve anlam |
|---|---|---|
| `id` | INTEGER | Primary key |
| `webauthn_user_id` | TEXT | Not null, unique; 32 rastgele baytın padding'siz Base64URL biçimi |
| `username` | TEXT | Not null, unique, boş olamaz; trim sonrası küçük harf |
| `email` | TEXT | Not null, unique, boş olamaz; trim sonrası küçük harf |
| `display_name` | TEXT | İsteğe bağlı görünen ad |
| `role` | TEXT | patient (varsayılan) veya doctor |
| `specialty` | TEXT | Yalnızca doktor için 1–80 karakterlik uzmanlık, diğer hesaplarda null |
| `approval_mode` | TEXT | `manual` (varsayılan) veya yalnızca doktorda `auto` |
| `consultation_fee` | INTEGER | Yalnızca doktorda, 0–100000 TL. Null belirtilmedi demektir |
| `experience_years` | INTEGER | Yalnızca doktorda, 0–60. Null belirtilmedi demektir |
| `bio` | TEXT | Yalnızca doktorda, 1–300 karakter kısa bilgi |
| `created_at`, `updated_at` | INTEGER | Not null UTC Unix timestamp milisaniye |
| `last_login_at` | INTEGER | Null olabilir; başarılı giriş zamanı |

E-posta doğrulaması yapılmadığından e-posta doğrulanmış kabul edilmez ve doğrulama alanı yoktur. Parola, parola hash'i ve biyometrik alan yoktur. WebAuthn user ID; kullanıcı adı/e-postadan bağımsız, kişisel bilgi içermeyen opaque kullanıcı kimliğidir. `decodeWebAuthnUserId()` bu değeri 32 baytlık `Uint8Array` olarak verir.

### `passkeys`

| Sütun | Tip | Kısıt ve anlam |
|---|---|---|
| `id` | INTEGER | Primary key |
| `user_id` | INTEGER | Not null; `users.id`, `ON DELETE CASCADE`; indeksli |
| `credential_id` | TEXT | Not null, unique; SimpleWebAuthn'dan alınan Base64URL değer, yeniden kodlanmaz |
| `public_key` | BLOB | Not null; byte dizisi kayıpsız saklanır |
| `counter` | INTEGER | Not null, varsayılan 0, negatif olamaz |
| `name` | TEXT | Not null, boş olamaz; kullanıcı etiketi |
| `transports` | TEXT | Null veya doğrulanmış JSON string dizisi |
| `device_type` | TEXT | Null veya `singleDevice` / `multiDevice` |
| `backed_up` | INTEGER | Null (bilinmiyor), 0 (false) veya 1 (true) |
| `aaguid` | TEXT | Null veya doğrulama sonucundan alınan metin |
| `created_at`, `updated_at` | INTEGER | Not null UTC Unix timestamp milisaniye |
| `last_used_at` | INTEGER | Null olabilir; son doğrulanmış kullanım zamanı |

Public key SQLite'a `Buffer` BLOB olarak yazılır ve okuma sırasında `Uint8Array` yapılır; SimpleWebAuthn v14.2.0 `WebAuthnCredential.publicKey` alanı `Uint8Array` bekler. `device_type` kurulu `CredentialDeviceType` türüyle uyumludur. `backed_up=null` bilinmeyen durumu korur. Credential kaydı fiziksel cihaz kimliğini kanıtlamaz; private key, Touch ID/Face ID verisi, parmak izi veya cihaz PIN'i saklanmaz.

Credential kimliği için unique kısıtı tüm kullanıcılar arasında tekrar kullanımı önler. Kullanıcıya gösterilen `findPasskeysByUserId()` özeti public key, credential ID, transports ve AAGUID içermez. Authentication için `findPasskeyByCredentialId()` ayrı teknik kaydı döndürür.

### `appointments`

004 migration’ı mevcut doktorlara Genel Tıp uzmanlığını atar. Randevu tablosu boş başlar. `id` birincil anahtardır. `patient_id` ve `doctor_id` farklı kullanıcıları gösteren zorunlu dış anahtarlardır. Randevusu olan hesaplar silinemez. `starts_at`, `created_at` ve `updated_at` UTC Unix milisaniye olarak tutulur. Randevu başlangıcı yarım saat sınırında olmalıdır.

`status`, doktor elle onaylıyorsa `pending`, otomatik onaylıyorsa `scheduled` olarak başlar. Geçerli geçişler README’deki [durum tablosundadır](../README.md#durum-geçişleri). Güncelleme sorgusu kayıt numarası, sahip, zaman ve mevcut durumu birlikte denetler. `appointments_active_slot` kısmi benzersiz indeksi aynı doktor ve saat için ikinci bekleyen veya planlanmış kaydı engeller. IMMEDIATE transaction içinde çakışan INSERT kayıt döndürmez ve API 409 yanıtı verir. İki ek indeks hasta ve doktor listelerini başlangıç zamanına göre destekler.

006 migration’ı `appointments_patient_active_slot` kısmi benzersiz indeksini ekler. Bir hastanın aynı başlangıç zamanında yalnızca bir etkin kaydı olabilir. İptal edilen ve reddedilen kayıtlar indekse girmez. Servis aynı kuralı INSERT öncesinde, aynı IMMEDIATE transaction içinde denetler ve 409 döner. Migration çakışan eski kayıt bulursa uygulanmaz ve veriyi değiştirmez.

007 migration’ı durum kısıtını genişletmek için tabloyu aynı transaction içinde yeniden kurar. Eski kayıtları kimlikleriyle taşır, iki benzersiz ve iki yardımcı indeksi yeniden oluşturur. İki benzersiz indeks artık `pending` ve `scheduled` kayıtlarını kapsar. Bu sürümden önce yalnızca hasta iptal edebildiği için eski iptallerin `closed_by` değeri `patient` olur. Mevcut doktorlar `manual` onayla başlar.

| Yeni sütun | Anlam |
|---|---|
| `previous_starts_at` | Saat değiştiyse bir önceki başlangıç, yoksa null |
| `closed_by` | İptal veya reddi yapan taraf: `patient` veya `doctor` |
| `reason` | Doktorun isteğe bağlı nedeni, 1–200 karakter |

Süresi dolan talep ayrı bir durum olarak saklanmaz. `pending` kaydın başlangıcı geçmişse arayüz "Süresi doldu" gösterir. Saat değiştirme isteği randevunun mevcut saatini de taşır, saat o sırada değişmişse 409 döner.

008 migration’ı `visit_reason` sütununu ekler. Hastanın isteğe bağlı randevu nedenidir, 1–200 karakterdir ve eski kayıtlarda null kalır. Yalnızca randevunun hastasına ve doktoruna döner.

010 migration’ı `fee` ve `paid_at` sütunlarını ekler. `fee`, talep anında doktorun ücretinden aynı transaction içinde kopyalanır, 0–100000 TL’dir ve null belirtilmedi demektir. `paid_at`, doktorun ödendi işaretinin zamanıdır. `CHECK` kısıtı bu işarete yalnızca tamamlanmış ve ücreti 0’dan büyük randevuda izin verir. Eski doktor ve randevularda üç sütun da null kalır.

014 migration’ı durum kısıtına `no_show` değerini ve `visit_type` sütununu (`first`, `control`) ekler. Eski randevularda `visit_type` null kalır ve "Belirtilmedi" gösterilir. SQLite `CHECK` kısıtını değiştiremediği için `appointments` ve ona bağlı `appointment_events`, `notifications`, `doctor_notes` ve `ratings` tabloları aynı transaction içinde yeniden kurulur. Kayıtlar kimlikleriyle taşınır, indeksler yeniden oluşturulur.

### `appointment_events` ve `notifications`

011 migration’ı iki tabloyu boş ekler. `appointment_events`, randevudaki her değişikliği türü, yapan rolü (`patient`, `doctor`, `system`), o andaki randevu saati ve zamanıyla tutar. Türler: `REQUESTED`, `APPROVED`, `REJECTED`, `WITHDRAWN`, `CANCELLED`, `RESCHEDULED`, `COMPLETED`, `PAID`, `UNPAID`. 014 migration’ı `NO_SHOW` türünü ekler ve `RESCHEDULED` hareketinde hasta rolüne izin verir. `CHECK` kısıtı tür ve rol eşleşmesini denetler. `previous_starts_at` yalnızca saat değişikliğinde doludur. Otomatik onay `system` rolüyle yazılır.

`notifications` metin saklamaz, hareketi ve alıcısını gösterir. `event_id` benzersizdir, bu yüzden bir hareket en fazla bir kişiye bildirilir. `read_at` null ise bildirim okunmamıştır. Randevu değişikliği, hareketi ve bildirimi aynı IMMEDIATE transaction içinde yazılır.

Eski randevular için kayıt üretilmez. İlk hareketi `REQUESTED` olmayan randevunun ayrıntısında, `schema_migrations` içindeki 011 uygulama zamanından önceki hareketlerin kaydedilmediği yazar. Neden metinleri bu tablolarda tutulmaz.

### `doctor_notes`

012 migration’ı bu tabloyu boş ekler. Bir randevunun en fazla bir notu olur, `appointment_id` birincil anahtardır. `note` 1–500 karakterdir, silinen not satırıyla birlikte kalkar. Not, randevu sorgularına karışmaması için `appointments` içinde değil ayrı tablodadır. Yazma ve okumadan önce randevunun oturumdaki doktora ait olduğu denetlenir.

### `favorites`, `waitlist` ve `ratings`

013 migration’ı üç tabloyu boş ekler. `favorites` hasta ve doktor çiftini bir kez tutar. `waitlist` hasta, doktor ve Türkiye takvimindeki günü (`YYYY-AA-GG`) bir kez tutar. Randevu alınınca veya randevu o güne taşınınca kayıt silinir, geçmiş günler listede gösterilmez ve sonraki randevu veya bekleme işleminde temizlenir. `ratings` randevu başına 1–5 arası tek puan tutar. Yalnızca tamamlanmış randevunun puanlanabilmesi ve listeye giriş koşulları serviste, aynı IMMEDIATE transaction içinde denetlenir.

Bekleme listesi bildiriminin randevusu olmadığı için `notifications` tablosu aynı transaction içinde yeniden kurulur, eski bildirimler kimlikleri ve okundu zamanlarıyla taşınır. `CHECK` kısıtı bir bildirimin ya bir harekete (`event_id`) ya da bir doktor ve güne (`doctor_id`, `open_date`, `created_at`) bağlı olmasını sağlar.

014 migration’ı iki tür daha ekler. Hatırlatma `appointment_id`, `open_date`, `starts_at` ve `created_at` ile tutulur, `UNIQUE (appointment_id, open_date)` aynı gün için ikinci hatırlatmayı engeller. Hesap bildirimi `security_event_id` ile bir `LOGIN_SUCCESS` veya `PASSKEY_ADDED` olayına bağlanır. Bir bildirim bu dört kaynaktan yalnızca birini gösterir.

### `doctor_blocks`

008 migration’ı bu tabloyu ekler. Her satır, doktorun kapattığı yarım saatlik bir başlangıçtır. `doctor_id` ve `starts_at` birlikte birincil anahtardır. Tam gün kapatma, günün kalan saatlerini tek transaction içinde ekler. Yeniden açma satırları siler. Hafta sonu, tatil ve 60 gün kuralları tabloda tutulmaz, `src/services/clinicCalendar.js` içinde hesaplanır.

Kapatma, randevu alma, onaylama ve taşıma IMMEDIATE transaction kullanır ve hem `appointments` hem `doctor_blocks` tablosunu denetler. Bu nedenle aynı saat için eş zamanlı kapatma ve randevu isteğinden yalnızca biri başarılı olur, diğeri 409 alır.

### `doctor_invites`

005 migration’ı bu tabloyu ekler. Tablo 32 bayt rastgele kodun SHA-256 özetini (digest, BLOB birincil anahtar), son geçerlilik zamanını (expires_at) ve kullanım zamanını (used_at, başlangıçta NULL) tutar. Zamanlar UTC Unix milisaniyesidir. Migration mevcut kullanıcı, Passkey ve randevu kayıtlarını değiştirmez. Davet yalnızca süresi dolmamış ve kullanılmamışsa koşullu UPDATE ile tüketilir. İşlem hesap, rol, uzmanlık, Passkey ve başarı olayıyla birlikte geri alınabilir.

### `security_events`

| Sütun | Tip | Kısıt ve anlam |
|---|---|---|
| `id` | INTEGER | Primary key |
| `user_id` | INTEGER | Null olabilir; `users.id`, `ON DELETE SET NULL` |
| `event_type` | TEXT | Not null; merkezi olay türlerinden biri |
| `success` | INTEGER | Not null, sadece 0/1 ve olay türüyle tutarlı |
| `created_at` | INTEGER | Not null UTC Unix timestamp milisaniye |

Olay türleri: `REGISTER_SUCCESS`, `REGISTER_FAILED`, `LOGIN_SUCCESS`, `LOGIN_FAILED`, `PASSKEY_ADDED`, `PASSKEY_RENAMED`, `PASSKEY_REMOVED`, `PASSKEY_FAILED`, `LOGOUT`, `SESSION_CLOSED`, `OTHER_SESSIONS_CLOSED`, `PASSKEY_SESSIONS_CLOSED`. `LOGOUT` yalnızca kullanıcının kendi çıkışında yazılır, süresi dolan oturum olay üretmez. Başarı/failure eşleşmesi repository ve SQL `CHECK` ile denetlenir. Session ID, cookie, challenge, private key, token, ham WebAuthn yanıtı, gizli değer, IP ve tarayıcı parmak izi saklanmaz.

### `schema_migrations`

`version` primary key, `name` unique ve `applied_at` milisaniye timestamp sütunlarını tutar. Tablo migration runner tarafından transaction içinde oluşturulur.

## İndeksler ve sorgular

- `users.username`, `users.email`, `users.webauthn_user_id` ve `passkeys.credential_id` unique kısıtları kendi indekslerini oluşturur; yinelenen indeks eklenmez.
- `passkeys_user_id_idx` kullanıcının credential'larını bulur.
- `security_events_user_created_idx(user_id, created_at DESC, id DESC)` kullanıcının yeni olaylarını sıralı ve sınırlı okumayı destekler.
- Repository sorguları prepared statement kullanır; kullanıcı girdisi SQL metnine birleştirilmez.
- Passkey rename/remove sorguları hem Passkey ID hem kullanıcı ID ile sınırlandırılır. Son Passkey silme sayımı ve silme işlemi aynı immediate transaction içindedir.

## Repository katmanı

- `UserRepository`: create/find by ID/username/email/WebAuthn user ID ve `last_login_at` güncelleme. Kullanıcı adı ve e-posta trim edilip JavaScript `toLowerCase()` ile normalize edilir.
- `PasskeyRepository`: credential oluşturma, teknik credential sorgusu, güvenli Passkey özeti, sayım, kullanım güncelleme, sahiplik kontrollü ad değiştirme/kaldırma.
- `SecurityEventRepository`: olay türü-success tutarlılığını doğrulayarak kayıt ve kullanıcıya göre en yeni önce, 1-100 limitli liste. Giriş ve yeni Passkey olaylarında hesap sahibinin bildirimini de yazar.
- `AppointmentRepository`: doktor listesi, dolu saatler, kapalı saatler, randevu talebi ekleme ve sahiplik, durum ve zaman koşullu geçişler.
- `AppointmentEventRepository`: hareket, bildirim ve hatırlatma yazma, randevu geçmişi, kullanıcının bildirim listesi ve okundu işaretleri.
- `DoctorPanelRepository`: doktorun günü, ay kayıtları, hastanın aynı doktorla önceki randevuları ve doktor notu.
- `WaitlistRepository`: bekleme kaydı, geçmiş kayıtların temizliği ve yer açıldı bildirimi.
- `DoctorInviteRepository`: davet üretme, geçerlilik denetimi ve tek kullanımlık tüketim.

Passkey kaydında user, credential ve `REGISTER_SUCCESS` olayı tek `better-sqlite3` transaction'ında eklenir. `UserRepository.createUser({ webAuthnUserId })` options sırasında üretilen aynı ID'yi kaydeder; parametre verilmezse repository rastgele ID üretmeye devam eder. Credential veya event yazımı başarısız olursa user da rollback edilir. `REGISTER_FAILED` anonim kayıt olayları hassas kayıt bilgisi taşımadan best-effort yazılır.

## SimpleWebAuthn sürüm ve tip kaynağı

Kurulu paket `@simplewebauthn/server 14.2.0`'dır. Kurulu `esm/types/index.d.ts` içinde `WebAuthnCredential` için `id: Base64URLString`, `publicKey: Uint8Array`, `counter: number`, `transports?: string[]` tanımlıdır; `CredentialDeviceType` tam olarak `singleDevice | multiDevice`'tır. `verifyRegistrationResponse.d.ts` içindeki doğrulanmış `registrationInfo` alanları `aaguid: string`, `credentialDeviceType` ve `credentialBackedUp: boolean` içerir. Resmi [SimpleWebAuthn server dokümantasyonu](https://simplewebauthn.dev/docs/packages/server) public key'in ham bayt olarak saklanmasını ve kullanımda `Uint8Array` olarak verilmesini açıklar.

## Test ve doğrulama

`npm test` repository ve migration testlerini bellek veya geçici dosyada çalıştırır. Bütün migration'lar temiz kurulumda ile 005–012 şemalarından yükseltmede `integrity_check` ve `foreign_key_check` ile denendi. Güncel test sonucu [test planındadır](TEST_PLAN.md). Binary test verileri yalnızca BLOB saklama testidir; gerçek WebAuthn kayıt veya giriş testi değildir.
