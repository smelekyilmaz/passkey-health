# Değişiklik günlüğü

Bu dosya aşama bazında tamamlanan değişiklikleri kaydeder.

## Aşama 0 - Proje kurulumu ve temel altyapı

- Node.js 22+ ESM npm projesi ve kilit dosyası oluşturuldu.
- Express uygulaması, health endpoint'i, statik başlangıç sayfası, hata yönetimi ve kontrollü sunucu kapanışı eklendi.
- Yerel ortam örneği, Git ignore kuralları, proje talimatları ve Türkçe teknik belgeler eklendi.
- Aşama 0 health ve statik dosya testleri eklendi.

## Aşama 1 - Veritabanı mimarisi (Tamamlandı)

- Proje köküne sabitlenen, foreign key/WAL/busy timeout etkin SQLite bağlantısı ve kontrollü kapatma eklendi.
- Transaction tabanlı, tekrarlı çalıştırmada veriyi koruyan migration runner ve ilk ilişkisel şema eklendi.
- User, Passkey ve güvenlik olayı repository'leri; kullanıcı/credential sınırları ve son Passkey koruması eklendi.
- Testler bellek veritabanı ve geçici dosyayla izole edildi; Aşama 0 testleri regresyon paketinde tutuldu.
- Veritabanı mimarisi ve çalışma kuralları belgelendi.

## Aşama 2 - Gerçek Passkey kayıt sistemi (son doğrulama aşamasında)

- SimpleWebAuthn 14.2.0 ile registration options ve server verification akışları eklendi.
- 5 dakikalık, session-bound, tek kullanımlık geçici challenge ve CSRF koruması eklendi.
- Kullanıcı, credential ve REGISTER_SUCCESS verisi tek DB transaction'ında yazılıyor.
- Kayıt formu, yerel browser bundle, rate limit, origin/content-type kontrolü ve registration belgeleri eklendi.
- Otomatik HTTP/repository ve challenge testleri eklendi; fiziksel authenticator doğrulaması kullanıcı tarafından manuel yapılmalıdır.

## Aşama 2.5 - GitHub güvenli yükleme hazırlığı

- `.gitignore` secret, SQLite/WAL, log, editor, test output, temp ve private-key kurallarını kapsayacak şekilde genişletildi.
- README başka bilgisayarda kurulum adımları, ortam secret üretimi, migration ve özellik durumlarıyla düzenlendi.
- AGENTS.md'ye aşama bazlı Git kontrolü, Conventional Commits ve kullanıcı onaylı push kuralları eklendi.
- Local depo `main` branch'inde ve commit'siz; hedef URL kullanıcı adı yer tutucusu içerdiği, origin/gh auth olmadığı için GitHub görünürlüğü ve push henüz doğrulanamadı.

## Aşama 2.6 - HTTPS proxy ve gerçek Android doğrulaması

- Cloudflare HTTPS Quick Tunnel üzerinden Android Chrome'da parmak iziyle gerçek Passkey kaydı tamamlandı.
- Production'da tek güvenilen HTTPS proxy arkasında `TRUST_PROXY=1` yapılandırması eklenerek Secure session cookie'nin doğru işlendiği doğrulandı.
- Trust proxy varsayılan olarak kapalıdır; yalnızca açıkça `1` değeri kabul edilir ve regresyon testi eklenmiştir.
- Gerçek kayıt için izole SQLite DB'de kullanıcı, Passkey ve REGISTER_SUCCESS verisi doğrulandı; fiziksel cihaz testi otomatik testten ayrı tutulur.