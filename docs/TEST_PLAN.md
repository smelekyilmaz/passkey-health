# Test Planı

## Aşama 0 otomatik testleri

- `GET /api/health` HTTP 200 ve beklenen JSON alanlarını döndürür.
- Tanımlanmamış API rotası yapılandırılmış JSON 404 döndürür.
- Başlangıç HTML'i, CSS ve JavaScript statik dosyaları HTTP 200 ile sunulur.
- `.env` HTTP üzerinden erişilemez.
- Helmet başlıkları etkin; `X-Powered-By` başlığı kapalıdır.
- Trust proxy varsayılan olarak kapalıdır; yalnızca açıkça `1` değeriyle tek güvenilen proxy hop'u etkinleşir.
- SQLite foreign key, busy timeout ve dosya tabanlı WAL davranışı doğrulanır.
- İlk migration, idempotent ikinci çalışma ve başarısız migration rollback'i sınanır.
- Kullanıcı normalizasyonu, uniqueness, WebAuthn user ID üretimi/çözümü ve son giriş zamanı sınanır.
- Passkey BLOB dönüşümü, transports, sayaç sınırları, çoklu credential, sahiplik ve son credential silme koruması sınanır.
- Güvenlik olayı tür/başarı eşleşmesi, kullanıcıya göre sıralı limitli sorgu ve kullanıcı silme davranışı sınanır.
- Geçici dosya DB'si kapanıp açılınca veriyi korur; public path reddedilir ve HTTP statik erişimi 404 olur.
- `PRAGMA integrity_check` `ok`, `PRAGMA foreign_key_check` boş sonuç verir.

## Aşama 2 otomatik testleri

- SimpleWebAuthn 14.2.0 gerçek `generateRegistrationOptions()` ile resident key/user verification required seçenekleri üretir.
- Registration input, username/email normalization, sınırlar ve duplicate hesaplar kontrol edilir.
- Challenge TTL, session/flow/CSRF eşleşmesi, tek tüketim, cleanup ve kayıt kapasitesi sınanır.
- Verifier çağrısına beklenen challenge, yapılandırılmış origin/RP ID ve user verification şartı verildiği stub ile kontrol edilir.
- Kurulu SimpleWebAuthn verifier'ı sentetik/geçersiz response'u reddeder.
- Doğrulama başarısızlığı ve `userVerified=false` kalıcı kayıt üretmez.
- Başarılı verifier sonucuyla userID options ile DB'de eşleşir; user/passkey/success event tek transaction'da yazılır ve rollback sınanır.
- Registration route rate limit, Origin, içerik türü, parser hatası, no-store ve response gizliliği kontrol edilir.
- Kayıt HTML'i, JavaScript ve yalnızca gerekli yerel WebAuthn bundle'ı yüklenir.

Bu otomatik testler kriptografik authenticator response üretmez. Gerçek WebAuthn kayıt doğrulaması ve platform/security-key deneyimi manuel testte ayrı raporlanır.

## Sonraki aşamalarda eklenecek senaryolar

- Ortam ayarlarının eksik/hatalı değerlerde açık hata vermesi.
- Ek migration'lar ve şema değişikliği geriye uyumluluk testleri.
- Kullanıcı adı/e-posta doğrulaması, tekrar kayıt ve parametreli sorgular.
- Registration challenge'ın süreli/tek kullanımlık olması; doğru origin, RP ID, imza ve kullanıcı doğrulaması; geçersiz assertion reddi.
- Authentication challenge, başarılı/başarısız giriş, credential sayacı ve kullanıcı varlığını sızdırmayan hata yanıtları.
- Oturum sabitleme önleme, cookie seçenekleri, CSRF, çıkış ve yetkilendirme.
- Birden fazla Passkey, ad değiştirme, son aktif credential'ı kaldıramama ve hassas işlemde yeniden doğrulama.
- Kullanıcıya ait olmayan credential erişiminin reddi; erişim kontrolleri.
- Sağlık, güvenlik olayları ve oturum yönetimi arayüzlerinin API entegrasyonu.
- Gerçek WebAuthn kayıt/giriş senaryoları, desteklenen tarayıcı ve authenticator ile manuel uçtan uca doğrulama.

## Çalıştırma

```sh
npm test
```

Her aşamada o aşamanın testleri ve önceki aşamaların regresyon testleri çalıştırılmalıdır. Gerçek authenticator gerektiren testler otomatik birim testlerinin başarılı olmasından ayrı raporlanmalıdır.