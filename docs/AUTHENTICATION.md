# Passkey ile Authentication

## Kapsam

Aşama 3, kullanıcı adı/e-posta/parola istemeden discoverable WebAuthn credential ile giriş yapar. Kayıt akışı değişmez; mevcut kullanıcı, credential ve WebAuthn user ID verileri kullanılır.

## Endpoint'ler

### `POST /api/auth/login/options`

- Discoverable credential için `allowCredentials: []` üretir.
- `rpID` mevcut ortam yapılandırmasından gelir.
- `userVerification: required` ve 60 saniyelik timeout kullanır.
- Challenge, session-bound flow ID ve CSRF token 5 dakikalık challenge service içinde saklanır.
- Yanıt `Cache-Control: no-store` ile döner.

### `POST /api/auth/login/verify`

- Aynı session cookie ve `X-Authentication-CSRF` başlığını gerektirir.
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

## Session

Başarılı verify sonrasında session regeneration yapılır. `authenticatedUserId` doğrulanmış DB kaydından alınır ve session'a yazılır. Session save tamamlanmadan başarı yanıtı döndürülmez.

Cookie `HttpOnly`, `SameSite=Strict` ve production'da `Secure` olur. Tek güvenilen HTTPS reverse proxy arkasında `TRUST_PROXY=1` kullanılabilir; varsayılan kapalıdır.

## Güvenlik sınırları

- Challenge kayıt ve authentication akışları için ayrı service instance kullanır.
- Unknown credential, wrong userHandle, invalid signature, wrong challenge/origin/RP ID, missing UV ve invalid counter güvenli genel hata üretir.
- Başarısız denemelerde LOGIN_FAILED event'i kaydedilir.
- Başarılı doğrulama olmadan session, counter veya last-login güncellenmez.
- Counter=0 ile çalışan authenticator kabul edilir; yeni counter negatif veya geçersizse reddedilir.
- Registration ve authentication rate limitleri ayrıdır.
- Challenge/session state production'da çok süreçli paylaşılmış store'a geçirilmeden kullanılmamalıdır.

## Testler

İzole `:memory:` ve geçici dosya DB kullanılır. Otomatik testler gerçek SimpleWebAuthn options/verifier sözleşmesini, stub doğrulama sonuçlarını, session, counter, last-used, event, replay, TTL, CSRF, origin ve rate limit davranışını kapsar.

Stub kullanılan testler gerçek authenticator davranışı olarak raporlanmaz. Chrome DevTools Protocol sanal authenticator ile kayıt ve giriş uçtan uca doğrulandı; Chromium virtual authenticator'ın boş allowCredentials discoverable assertion sınırı nedeniyle test harness'ta explicit credential descriptor kullanıldı. Sunucu kriptografik doğrulaması bypass edilmedi.

MacBook Chrome + Bitwarden üzerinde gerçek discoverable Passkey giriş tamamlandı; `allowCredentials: []` ile Passkey seçimi gerçekleşti ve authenticated session oluştu. Android Chrome gerçek Passkey kaydı ayrı manuel doğrulama olarak tutulur. Gerçek Android giriş testi henüz yapılmamıştır.
