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

## Aşama 3 otomatik testleri

- Gerçek `generateAuthenticationOptions()` discoverable credential, `allowCredentials: []`, required UV ve 60 saniyelik timeout üretir.
- Gerçek `verifyAuthenticationResponse()` çağrısına expected challenge, origin, RP ID, stored credential ve required UV verilir.
- Kurulu SimpleWebAuthn verifier sentetik response'u reddeder; stub kullanılan testler açıkça ayrıdır.
- Bilinmeyen credential, wrong userHandle, wrong public key, invalid signature, wrong challenge, expired/replayed challenge ve concurrent replay reddedilir.
- Missing UV, invalid counter, CSRF, wrong origin ve rate limit ihlali güvenli hata üretir.
- Başarılı authentication session regeneration, authenticated session, counter, last-used, last-login ve LOGIN_SUCCESS transaction'ını doğrular.
- Counter=0 authenticator kabul edilir; başarısız doğrulamada session oluşturulmaz.
- Login HTML, script ve yerel WebAuthn bundle statik sunulur.
- Chrome DevTools Protocol sanal authenticator ile kayıt→giriş→session E2E geçer; Chromium virtual authenticator sınırı nedeniyle test harness explicit credential descriptor kullanır.
- MacBook Chrome + Bitwarden gerçek discoverable giriş manuel doğrulandı; Android Chrome gerçek kayıt testi ayrı tutulur.

## Aşama 4 — Oturum ve roller

81/81 otomatik test geçti. Bitwarden ile kayıt, giriş ve oturum manuel doğrulandı. İzole CDP testinde sanal authenticator ile hasta erişimi, doktor erişiminin reddi ve güvenli çıkış doğrulandı. Girişte authenticated=true, profil ve hasta 200, doktor 403 döndü. Çıkış 204 sonrasında authenticated=false oldu ve üç korumalı uç da 401 döndürdü. Supertest eski cookie ile erişimin reddedildiğini doğruladı.

- Otomatik testlerde eski cookie, anonim erişim, rol değişimi, silinen kullanıcı, kayıt sırasında doctor talebi, yanlış origin ve eksik veya yanlış CSRF reddedilir. Sanal saat ile 30 dakika hareketsizlik ve etkin kullanımda 8 saat sınanır.
- Üretim cookie testi için `NODE_ENV=production EXPECTED_ORIGIN=https://localhost node --test tests/secure-cookie.test.js` çalıştırılır.
- CDP ile ayrı bellek DB üzerinde keşfedilebilir CTAP2 sanal authenticator kullanılır. Kayıt 201, giriş 200, authenticated=true, profil ve hasta 200, doktor 403, çıkış 204, authenticated=false ve korumalı uçlar 401 beklenir.
- Manuel Bitwarden testi için Chrome ile http://localhost:3000/login.html açılır. Kayıtlı Passkey seçilir. Hesabım sayfasında ad ve rol kontrol edilir. Güvenli çıkıştan sonra /account.html tekrar açıldığında giriş sayfasına dönülmelidir. Token ve cookie kaydedilmez. Bu test CDP ve verifier stub testlerinden ayrı raporlanır.

## Sonraki aşamalarda eklenecek senaryolar

- Ortam ayarlarının eksik/hatalı değerlerde açık hata vermesi.
- Ek migration'lar ve şema değişikliği geriye uyumluluk testleri.
- Kullanıcı adı/e-posta doğrulaması, tekrar kayıt ve parametreli sorgular.
- Tam yetkilendirme, rol ve korumalı panel erişim kontrolleri.
- Birden fazla Passkey, ad değiştirme, son aktif credential'ı kaldıramama ve hassas işlemde yeniden doğrulama.
- Kullanıcıya ait olmayan credential erişiminin reddi; erişim kontrolleri.
- Sağlık, güvenlik olayları ve oturum yönetimi arayüzlerinin API entegrasyonu.
- Gerçek WebAuthn kayıt/giriş senaryoları, desteklenen tarayıcı ve authenticator ile manuel uçtan uca doğrulama.

## Çalıştırma

```sh
npm test
```

Her aşamada o aşamanın testleri ve önceki aşamaların regresyon testleri çalıştırılmalıdır. Gerçek authenticator gerektiren testler otomatik birim testlerinin başarılı olmasından ayrı raporlanmalıdır.