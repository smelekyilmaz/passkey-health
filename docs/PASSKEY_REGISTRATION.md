# Passkey ile Kayıt

## Passkey ve WebAuthn

Passkey, WebAuthn/FIDO2 standardıyla bir relying party (RP) için oluşturulan public-key credential'dır. Kayıt sırasında authenticator bir private key üretir ve public key'i RP'ye gönderir. Private key, biyometri ve cihaz PIN'i authenticator/credential provider içinde kalır. Sunucu yalnızca public key ve doğrulama için gerekli credential metadata'sını saklar. Passkey ile fiziksel cihaz birebir aynı kavram değildir; credential senkronize edilebilir.

Kullanıcı doğrulaması (UV), authenticator'ın kullanıcıyı yerel PIN/biometri/benzeri yöntemle doğruladığını belirtir; biyometrik örnek sunucuya gönderilmez. `residentKey: required` discoverable credential talep eder. `authenticatorAttachment` özellikle seçilmediğinden platform authenticator zorunlu değildir.

## RP ID, origin ve challenge

- **RP ID**: `localhost`; credential'ın hangi relying party için geçerli olduğunu sınırlar.
- **Origin**: `http://localhost:3000`; tarayıcı sayfasının kaynağıdır. İstek başlığından türetilmez, `.env` yapılandırmasından alınır.
- **Challenge**: Sunucunun ürettiği, authenticator'ın imzaladığı tek kullanımlık rastgele değer. Challenge en fazla 5 dakika geçerli, anonim session ve kayıt flow ID'siyle ilişkili, verify denemesinde atomik olarak tüketilir.

WebAuthn user ID, kullanıcı adı/e-posta değildir. Her kayıt başlangıcında 32 kriptografik rastgele bayt üretilir; SimpleWebAuthn v14.2.0'ın beklediği `Uint8Array` olarak options'a verilir. Aynı değerin Base64URL metni geçici server state'te tutulur ve doğrulama başarılı olduğunda `users.webauthn_user_id` alanına aynı metin yazılır.

## SimpleWebAuthn 14.2.0 API

Kurulu server ve browser sürümleri `14.2.0`'dır. Server `generateRegistrationOptions()` imzası `userID?: Uint8Array` kabul eder. `verifyRegistrationResponse()` için doğrulanmış tipler `registrationInfo.credential` (`id`, `publicKey`, `counter`, `transports`), `credentialDeviceType`, `credentialBackedUp`, `aaguid` ve `userVerified` sağlar. Browser `startRegistration({ optionsJSON })` tek obje parametresi alır. `browserSupportsWebAuthn()` senkron, `platformAuthenticatorIsAvailable()` async feature detector'dır.

Resmi belgeler: [SimpleWebAuthn server](https://simplewebauthn.dev/docs/packages/server) ve [browser](https://simplewebauthn.dev/docs/packages/browser). Yerel tarayıcı asset'i yalnızca kurulu `@simplewebauthn/browser 14.2.0` UMD bundle'ıdır; `node_modules` HTTP üzerinden sunulmaz.

## Kayıt akışı

```mermaid
sequenceDiagram
    actor Kullanıcı
    participant Browser as Tarayıcı
    participant API as Express kayıt API'si
    participant Session as Anonim session + challenge store
    participant Authenticator as Authenticator / passkey provider
    participant DB as SQLite

    Kullanıcı->>Browser: Formu doldurur ve kayıt ister
    Browser->>API: POST /api/auth/register/options
    API->>API: Origin, JSON, rate limit ve girdileri doğrula
    API->>DB: Username/email çakışmasını kontrol et (yazma yok)
    API->>Session: 5 dk challenge, CSRF, flow ve normalize veriyi sakla
    API-->>Browser: Registration options + HttpOnly session cookie
    Browser->>Authenticator: startRegistration(optionsJSON)
    Authenticator-->>Kullanıcı: Desteklenen yöntemle kullanıcı onayı
    Authenticator-->>Browser: RegistrationResponseJSON
    Browser->>API: POST /api/auth/register/verify + cookie + CSRF
    API->>Session: Challenge'ı tek kullanımlık tüket
    API->>API: Verify challenge, origin, RP ID, imza ve UV
    alt Doğrulama başarılı
        API->>DB: Transaction: user + passkey + REGISTER_SUCCESS
        DB-->>API: Commit
        API-->>Browser: 201 başarı (hassas credential alanı yok)
    else Doğrulama veya yazma başarısız
        API->>DB: Rollback / anonim REGISTER_FAILED
        API-->>Browser: Güvenli Türkçe hata
    end
```

## Endpoint'ler

### `POST /api/auth/register/options`

İstek alanları: `username`, `email`, isteğe bağlı `displayName`, `passkeyName`. Girdiler sunucuda trim/lowercase ve uzunluk/biçim kontrollerinden geçer. Bu istek `users` veya `passkeys` tablosuna yazmaz. Options içinde `attestation: none`, `residentKey: required`, `userVerification: required` bulunur; RP ID ve origin sabit ortam yapılandırmasından gelir. Yanıt `Cache-Control: no-store` ile döner.

Örnek istek:

```json
{
    "username": "test.patient",
    "email": "test.patient@example.test",
    "displayName": "Test Patient",
    "passkeyName": "Test laptop"
}
```

Özet yanıt biçimi (challenge ve user ID temsili değerlerdir):

```json
{
    "success": true,
    "options": {
        "rp": { "name": "Passkey Health", "id": "localhost" },
        "user": { "id": "<32-byte-base64url>", "name": "test.patient", "displayName": "Test Patient" },
        "challenge": "<server-generated-challenge>",
        "attestation": "none",
        "authenticatorSelection": { "residentKey": "required", "userVerification": "required" }
    },
    "flowId": "<server-generated-flow-id>",
    "csrfToken": "<server-generated-csrf-token>",
    "expiresAt": 1797087000000
}
```

### `POST /api/auth/register/verify`

İstek `flowId`, browser `RegistrationResponseJSON` gövdesi, aynı session cookie ve `X-Registration-CSRF` başlığı taşır. Sunucu kullanıcı verisini istek gövdesinden değil geçici server state'ten alır. Challenge session/flow/CSRF ve süresi kontrol edilerek tüketilir. SimpleWebAuthn imza, challenge, origin, RP ID ve UV doğrular. `verified`, `registrationInfo`, `userVerified`, credential alanları geçerli olmadan DB yazılmaz. Başarılı yanıt HTTP 201'dir ve credential ID/public key içermez; otomatik login yapılmaz.

İstek biçimi:

```json
{
    "flowId": "<options-response-flow-id>",
    "response": {
        "id": "<credential-id-base64url>",
        "rawId": "<credential-id-base64url>",
        "type": "public-key",
        "response": {
            "clientDataJSON": "<base64url>",
            "attestationObject": "<base64url>",
            "transports": ["internal"]
        },
        "clientExtensionResults": {}
    }
}
```

İstek ayrıca options yanıtıyla aynı `HttpOnly` session cookie'yi ve `X-Registration-CSRF: <csrfToken>` başlığını taşımalıdır. Başarı yanıtı:

```json
{
    "success": true,
    "message": "Passkey kaydınız başarıyla oluşturuldu."
}
```

## Geçici state ve güvenlik sınırları

Challenge ve kayıt alanları `localStorage`/`sessionStorage`'a yazılmaz. `express-session` cookie `HttpOnly`, `SameSite=Strict`, 5 dakika geçerli; production'da `Secure` olur. CSRF token server session'a bağlı tutulur ve verify isteğindeki özel header ile karşılaştırılır; Origin ayrıca yapılandırılmış origin'e tam eşleşmelidir. Kayıt istekleri rate-limitlidir, JSON gövde üst sınırı 16 KB'dır.

Geçici challenge map'i ve express-session varsayılan MemoryStore geliştirme içindir: uygulama yeniden başlayınca state kaybolur ve birden fazla Node process arasında paylaşılmaz. Üretimde ortak, TTL destekli session/challenge store, HTTPS ve dağıtıma uygun rate-limit store gerekir. HTTPS reverse proxy arkasında `TRUST_PROXY=1` yalnızca tam olarak bir güvenilen proxy hop'u bulunduğunda ayarlanmalıdır. Bu değer varsayılan olarak kapalıdır; başka bir proxy katmanı veya doğrudan erişim için kullanılmaz. Bu aşamada kalıcı kullanıcı login session'ı kurulmaz, e-posta doğrulanmış sayılmaz, parola yoktur.

## Otomatik testler

`npm test` kayıt options/verify HTTP akışını ve Aşama 0-1 regresyonlarını çalıştırır. Registration endpoint testleri izole `:memory:` DB kullanır. Kapsam; options formatı, duplicate girdiler, origin/content-type, challenge TTL/session/flow/CSRF, rate limit, userID eşleşmesi, UV şartı, credential uniqueness, transaction commit/rollback, hassas yanıtların dışlanması ve tek güvenilen proxy yapılandırmasıdır. Son tam çalıştırmada 73 test geçti.

Kayıt testleri verifier'ın sonuçlarını stub'lar. Bunlar gerçek attestation imzasını veya authenticator davranışını doğrulamaz. Android Chrome üzerinde parmak iziyle gerçek Passkey kaydı HTTPS tunnel ortamında tamamlandı; bu manuel doğrulama otomatik testler ve diğer cihazlar için genel sonuç sayılmaz.

## Manuel test rehberi

1. Uygulamayı `npm run dev` ile başlat ve güncel Chrome veya Safari'nin tam masaüstü tarayıcısını aç: <http://localhost:3000/register.html>.
2. Kullanıcı adı olarak `test.patient`, e-posta için gerçek olmayan test adresi biçiminde `test.patient@example.test`, görünen ad ve Passkey adı gir. Gerçek kişisel/biyometrik veri kullanma.
3. **Passkey ile kayıt ol** düğmesine bas. Tarayıcı WebAuthn arayüzü açılırsa kullanacağın authenticator/platformun adımlarını kendin onayla. Kod bu adımı otomatikleştirmez.
4. Paylaşılan VS Code Chromium test bağlamında platform authenticator sorgusu `false`; sayfa security key/telefonla devam edilebileceğini bildiriyor. Harici güvenlik anahtarı veya tarayıcının desteklediği telefon/hybrid yöntemi yoksa gerçek kayıt tamamlanamaz. Ayrı Chrome/Safari veya gerçek cihaz sonucu bu paylaşılan tarayıcı testinden farklı olabilir.
5. Başarılı doğrulamada sayfada `Passkey kaydınız başarıyla oluşturuldu.` görünür. İptal/izin vermeme halinde başarı gösterilmez; Türkçe yeniden deneme mesajı görünür ve aynı challenge tekrar kullanılamaz.
6. Kayıt verisini içerik sızdırmadan kontrol etmek için aşağıdaki salt okunur sorgu yalnızca toplam sayıları ve public key uzunluğunu gösterir. Credential ID, public key baytları, e-posta ve challenge terminale yazdırılmaz. Uygulamaya demo kullanıcı eklenmedi; bu adım ancak form gerçekten tamamlandıktan sonra kayıt üretir.

    ```sh
    node --input-type=module -e 'import { closeDatabase, openDatabase } from "./src/database/connection.js"; const db = openDatabase(); try { for (const table of ["users", "passkeys", "security_events"]) console.log(`${table}=${db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count}`); console.log(`public_key_bytes=${db.prepare("SELECT length(public_key) AS size FROM passkeys ORDER BY id DESC LIMIT 1").get()?.size ?? 0}`); } finally { closeDatabase(db); }'
    ```
7. Uyum sorunu varsa browser adı/sürümü, işletim sistemi, `window.isSecureContext`, `PublicKeyCredential`/`navigator.credentials` API varlığı, platform authenticator sorgu sonucu ve tarayıcıdaki hata adını not et. Ham WebAuthn yanıtı veya cookie paylaşma.

## Bilinen uyumluluk ve doğrulama durumu

macOS 12.7.6 ve Intel x64 sistem bilgisi biliniyor; WebAuthn API desteği işletim sistemi mimarisinden tek başına çıkarılamaz. Android Chrome üzerinde HTTPS tunnel ile gerçek parmak izi Passkey kaydı tamamlandı. MacBook Chrome + Bitwarden gerçek discoverable giriş testi ayrı doğrulama olarak tutulur; diğer cihaz ve tarayıcılar için uyumluluk otomatik olarak varsayılmaz.

## Aşama 8C — Doktor daveti

Hasta kaydı POST /api/auth/register/options üzerinden devam eder. İstemcinin rol alanı dikkate alınmaz. POST /api/auth/register/doctor/options ayrıca displayName, specialty ve inviteCode ister. Ortak Origin, JSON ve hız sınırı uygulanır. Sunucu davetin özetini ve uzmanlığı geçici kayıt durumuna bağlar. Davet kodu WebAuthn seçeneklerine veya yanıta eklenmez.

Ortak POST /api/auth/register/verify oturum, CSRF, challenge ve WebAuthn doğrulamasından sonra daveti tekrar kontrol eder. IMMEDIATE transaction içinde tek satır güncellenemezse doktor kaydı reddedilir. Aynı kodla iki geçerli işlem yarışsa da yalnızca biri tamamlanır. Kod üretme yetkisi yerel terminale ve SQLite dosyasına yazma erişimine dayanır. [Bitwarden adımları](../README.md) yerel demo içindir.
