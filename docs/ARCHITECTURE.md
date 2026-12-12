# Mimari

## Mevcut Aşama 0-2 mimarisi

```text
Tarayıcı
  ├── GET /                -> public/index.html
  ├── /css ve /js          -> Express statik dosya sunucusu
  └── GET /api/health      -> health.routes.js -> JSON yanıtı

server.js -> src/app.js -> Helmet, JSON gövde sınırı, rotalar,
                           statik dosyalar, 404 ve hata middleware'leri
         -> connection.js -> better-sqlite3 -> data/passkey.sqlite
         -> migrate.js -> transaction -> schema_migrations + 001 schema

Repository'ler -> enjekte edilmiş Database bağlantısı -> prepared statements

POST /api/auth/register/options -> Origin + rate limit + express-session
  -> registration service -> SimpleWebAuthn options -> in-memory challenge map
POST /api/auth/register/verify -> session + flow + CSRF -> consume challenge
  -> SimpleWebAuthn verification -> SQLite transaction (user + passkey + event)
```

`server.js`, HTTP dinleyicisini açmadan önce SQLite bağlantısını kurar ve bekleyen migration'ları uygular; hata durumunda hatalı şemayla sunulmaz. SIGINT/SIGTERM sonrasında HTTP bağlantıları kapanınca DB bağlantısı da kapatılır. `src/app.js` veritabanı bağımlılığını `app.locals` üzerinden alabilir; health rotası DB kullanmaz. Ortam ayarları proje köküne göre çözümlenir. Migration komutu aynı runner'ı kullanır.

`users` birden fazla `passkeys` ve `security_events` kaydıyla ilişkilidir. Kullanıcı silinince Passkey'ler cascade silinir; güvenlik olaylarının `user_id` alanı null olur. Repository'ler bağlantıyı constructor ile alır ve SQL parametrelerini prepared statement olarak kullanır. Testler `:memory:` veya geçici dosyaya bağlanır; geliştirme DB'sine yazmaz.

## Planlanan mimari

```text
Tarayıcı UI
  -> Express rotaları / kontrolcüleri
  -> servis katmanı
       ├── SimpleWebAuthn: registration ve authentication
       ├── oturum / yetkilendirme
       └── SQLite veri erişimi
  -> SQLite repository'leri (mevcut user/credential/security event tabloları;
                             ileride session ve ek kayıtlar)
```

Registration uç noktaları uygulanmıştır. Challenge servisi tek süreçli bellek map'inde, session ise express-session varsayılan MemoryStore'unda tutulur; bu düzen geliştirme içindir ve yeniden başlatmada state kaybolur. Multi-process veya production dağıtımında paylaşılmış TTL destekli store ve uygun cookie/HTTPS yapılandırması gereklidir. Kayıt sonrası kalıcı login session kurulmaz. Passkey ile giriş henüz uygulanmamıştır. Fiziksel cihaz bilgisi credential verisinden çıkarılamıyorsa kullanıcıya sunulmayacaktır.

## Güven sınırları

- WebAuthn challenge ve assertion doğrulaması sunucu tarafında yapılmalıdır.
- Origin ve RP ID beklenen yapılandırmayla karşılaştırılmalıdır.
- Özel anahtar ve biyometrik veri sunucuya gönderilmez/saklanmaz.
- Üretim HTTPS kullanır; geliştirmede `localhost` güvenli bağlam istisnasından yararlanır.
- `.env` statik kökün dışındadır ve Git'te ignore edilir.