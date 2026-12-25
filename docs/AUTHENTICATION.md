# Passkey ile Authentication

## Kapsam

Kullanıcı adı, e-posta veya parola istemeden keşfedilebilir (discoverable) WebAuthn credential ile giriş yapılır.

## Endpoint'ler

### `POST /api/auth/login/options`

- Discoverable credential için `allowCredentials: []` üretir.
- `rpID` mevcut ortam yapılandırmasından gelir.
- `userVerification: required` ve 60 saniyelik timeout kullanır.
- IP başına 15 dakikada 40 istek kabul edilir.
- Challenge, session-bound flow ID ve CSRF token 5 dakikalık challenge service içinde saklanır.
- Yanıt `Cache-Control: no-store` ile döner.

### `POST /api/auth/login/verify`

- Aynı session cookie ve `X-Authentication-CSRF` başlığını gerektirir.
- IP başına 15 dakikada 10 başarısız istekten sonra 429 döner. Başarılı girişler sayılmaz.
- Challenge tek kullanımlık tüketilir; süresi dolmuş, tekrar kullanılan veya yanlış bağlamdaki istek reddedilir.
- Assertion'ın credential ID'si passkey repository'den bulunur.
- Saklanan public key, counter ve transports gerçek SimpleWebAuthn verifier'a verilir.
- `userHandle`, kayıt sırasında oluşturulan 32 baytlık WebAuthn user ID ile eşleştirilir.
- Origin, RP ID, challenge, signature ve user verification sunucuda doğrulanır.
- Başarılı doğrulama sonrası counter, last-used, last-login ve LOGIN_SUCCESS tek transaction'da yazılır.

### `GET /api/auth/session`

- Session'ın authenticated durumunu yalnızca boolean olarak döndürür.
- Credential ID, public key, kullanıcı bilgisi veya rol döndürmez.
- `Cache-Control: no-store` kullanır.

### Oturum gerektiren uçlar

- `GET /api/auth/profile`: oturum sahibinin adı, kullanıcı adı, güncel rolü, doktorda uzmanlığı ve CSRF token'ı.
- `GET /api/auth/patient` ve `GET /api/auth/doctor`: yalnızca ilgili role açıktır.
- `GET /api/auth/security-events`: hesabın son 50 olayı.
- `GET /api/auth/sessions`: hesabın açık oturumları. Gerçek oturum kimliği, IP adresi ve ham User-Agent dönmez.
- `DELETE /api/auth/sessions` ve `DELETE /api/auth/sessions/:id`: diğer oturumların tamamını veya birini kapatır. Aynı origin ve `X-CSRF-Token` ister. Kapatılan oturum sonraki isteğinde 401 ve `SESSION_CLOSED` alır.
- `POST /api/auth/logout`: aynı origin ve `X-CSRF-Token` ister. Oturumu siler, `LOGOUT` olayını yazar ve 204 döner. Olay yazılamazsa çıkış yine tamamlanır.

## Session

Başarılı verify sonrasında session regeneration yapılır. `authenticatedUserId` doğrulanmış DB kaydından alınır ve session'a yazılır. Session save tamamlanmadan başarı yanıtı döndürülmez. Oturum 30 dakika hareketsizlikte veya 8 saatte biter. Sunucu, oturumun hangi credential ile açıldığını bilir. Passkey kaldırılınca onunla açılmış diğer oturumlar hemen sonlanır, kaldırmayı yapan oturum açık kalır.

Cookie `HttpOnly`, `SameSite=Strict` ve production'da `Secure` olur. Tek güvenilen HTTPS reverse proxy arkasında `TRUST_PROXY=1` kullanılabilir; varsayılan kapalıdır.

## Güvenlik sınırları

- Challenge kayıt ve authentication akışları için ayrı service instance kullanır.
- Unknown credential, wrong userHandle, invalid signature, wrong challenge/origin/RP ID, missing UV ve invalid counter güvenli genel hata üretir.
- Başarısız denemelerde LOGIN_FAILED event'i kaydedilir. Hız sınırında reddedilen istek olay üretmez.
- Başarılı doğrulama olmadan session, counter veya last-login güncellenmez.
- Counter=0 ile çalışan authenticator kabul edilir; sayaç kullanan authenticator'da artmayan, negatif veya geçersiz counter reddedilir.
- Registration ve authentication rate limitleri ayrıdır.
- Challenge/session state production'da çok süreçli paylaşılmış store'a geçirilmeden kullanılmamalıdır.

## Testler

İzole `:memory:` ve geçici dosya DB kullanılır. Otomatik testler gerçek SimpleWebAuthn options/verifier sözleşmesini, stub doğrulama sonuçlarını, session, counter, last-used, event, replay, TTL, CSRF, origin ve rate limit davranışını kapsar.

Stub kullanılan testler gerçek authenticator davranışı olarak raporlanmaz. Chromium'da sanal authenticator ile kayıt ve giriş uçtan uca doğrulandı. Aşama 3'teki ilk denemede test betiği credential'ı açıkça belirtmişti; sonraki denemeler uygulamanın boş `allowCredentials` listesiyle geçti. Sunucu doğrulaması atlanmadı.

MacBook'ta Chrome ve Bitwarden ile gerçek giriş yalnızca Aşama 3 ve 4 sürümlerinde elle denendi, güncel sürümde tekrarlanmadı. Android'de gerçek giriş denenmedi.
