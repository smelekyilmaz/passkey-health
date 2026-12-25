# Aşama 8 — Nihai güvenlik ve entegrasyon incelemesi

21 Aralık 2026 · main · başlangıç 7034769 ve yerel Aşama 8 değişiklikleri

**Karar** — Kurgusal hesaplarla üniversite demosu için sınanan akışlar hazır. Gerçek sağlık verileriyle üretim kullanımı için onay verilmedi. Bu inceleme belirli regresyonları kapsar. Bağımsız sızma testi veya eksiksiz bir güvenlik denetimi değildir.

Bu belge 21 Aralık 2026 sürümünü anlatır. Doktor daveti ve sonraki düzeltmeler bu incelemeye dahil değildir. Güncel durum için [değişiklik günlüğüne](../CHANGELOG.md) ve [test planına](TEST_PLAN.md) bakın.

## Bulgular ve düzeltmeler

| Önem | Kanıt ve etki | Durum |
|---|---|---|
| Orta | 500 işleyicisi hata nesnesini tümüyle günlüğe aktarıyordu. Sentetik işaret içeren hatada günlük testi önce başarısız oldu. Gerçek veri sızıntısına dair kanıt yok. | Düzeltildi. Yalnızca INTERNAL_SERVER_ERROR yazılıyor. Yanıt ve günlük regresyon testi geçti. |
| Orta | Herkese açık smelekyilmaz/passkey-health deposunda GitHub dal API'si main için protected=false döndürdü. | Açık. Ana dal için inceleme ve başarılı test koşulu önerilir. Ayarlara dokunulmadı. |
| Yüksek, üretimde | Oturumlar MemoryStore'da, challenge ve kısa süreli yetkiler süreç belleğinde. Yeniden başlatmada durum kaybolur. Birden fazla süreç ortak durum kullanmaz. | Yerel demo ile sınırlı. Üretim öncesinde süreli ortak depolama ve atomik tek kullanımlık tüketim gerekir. |

## Otomatik doğrulama

Önceki 112 teste 7 test eklendi. npm test ile **119/119** geçti, atlanan test yok. npm audit taramasında bilinen açık bildirilmedi. Üretim ayarında yeniden çalıştırılan cookie testi 119'a dahildir.

| Kapsam | Sonuç ve kanıt |
|---|---|
| WebAuthn | authentication.test.js içinde geçici P-256 anahtarıyla imzalanmış doğru yanıt kabul edildi. Yanlış challenge, istemci Origin, RP ID özeti, eksik UV ve bozuk imza ayrı ayrı 400 döndü. Başarısız girişlerde oturum açılmadı ve sayaç değişmedi. |
| Kayıt ve giriş | registration, authentication ve challenge testleri zorunlu UV, yapılandırılmış RP ID ve Origin, geçersiz credential, userHandle, süre aşımı, tekrar ve eş zamanlı tekrar kullanımını kapsıyor. Kayıt birim testlerindeki taklit doğrulayıcı sonuçları gerçek cihaz kanıtı sayılmaz. İmzalı altı yeni test girişe aittir. |
| Anahtar yönetimi | passkey-management testleri başka hesabın anahtarını, son anahtarın silinmesini ve silinmiş anahtarla girişi reddetti. Yeniden doğrulama, oturum, işlem, hedef, tek kullanım ve 60 saniyelik yetki sınırı geçti. |
| Oturum ve yetki | Girişte oturum yenilendi. Önceki cookie ve çıkış sonrası cookie reddedildi. 30 dakika hareketsizlik, 8 saat üst sınır, HttpOnly, SameSite=Strict, CSRF, Origin, kayıt ve giriş hız sınırları geçti. Rol DB'den okunuyor. Güvenlik geçmişi yalnızca sahibinin son 50 olay türünü ve zamanını döndürdü. |
| API ve veri ayrımı | Eksik alanlar, bozuk JSON, geçersiz tarih ve kimlik, SQL ifadesi içeren girdiler ve istemcinin rol/sahiplik iddiaları sınandı. Başkasının randevusunu iptal etme, tamamlama ve anahtar değiştirme reddedildi. Kayıt, anahtar listesi ve geçmiş yanıtlarında izinli alanlar denetlendi. Tüm harici günlük sistemleri incelenmedi. |
| Klinik ve SQLite | Geçmiş zaman, mesai, dakika ve durum kuralları geçti. Aynı doktor ve saat için eş zamanlı iki isteğin biri kabul edildi. Tekrar migration, 004 öncesi kullanıcıların korunması, rollback ve geçici dosyayı yeniden açma testleri geçti. |

## Chromium CDP entegrasyonu

İki ayrı Node süreci sırayla localhost:38918 üzerinde çalıştı. Her birinde yeni SQLite :memory: bağlantısı, kurgusal hesaplar ve sanal CTAP2 doğrulayıcıları kullanıldı. Mevcut Aşama 7B betiklerinin bellek içi kopyaları kullanıldı. Bu koşular npm test sayısına dahil değildir.

1. Hasta ve doktor kayıtları 201 döndü. Doktor rolü yalnızca izole test DB'sinde hazırlandı. Kullanıcı adı girilmeden keşfedilebilir Passkey ile giriş yapıldı.
2. 21 Aralık 2026 sanal saatinde 14.00 randevusu oluşturuldu (201), iptal edildi (204) ve aynı saat tekrar alındı (201). Doktor başlangıçtan önce tamamlama düğmesi görmedi. Saat ilerletildikten sonra tamamlama 204 döndü. Hasta yenilemede güncel durumu gördü.
3. Geçmiş 200 döndü. Hesap oluşturma, giriş ve anahtar adı değişikliği metinleri doğrulandı. HTML içeren anahtar adı düz metin kaldı, resim öğesi oluşmadı. İki kullanıcı çıkış yaptı (204), profil istekleri 401 döndü.
4. Ayrı koşuda ikinci anahtar eklendi (201), yeniden adlandırıldı (204), girişte kullanıldı ve kaldırıldı (204). Silinen anahtar reddedildi (400), ilk anahtarla tekrar giriş geçti.
5. İki veritabanında da integrity_check sonucu ok, foreign_key_check sonucu sıfır satırdı. Tarayıcılar, sunucular ve bağlantılar kapatıldı. 38918 portunda dinleyici kalmadı. Geliştirme DB'si ve 3000 portundaki hizmet kullanılmadı.

## Üretim sınırları ve teslim

- Üretimde HTTP origin yapılandırması reddedilir. HTTPS sonlandırması ve doğrudan HTTP erişiminin engellenmesi dağıtımda doğrulanmalı. Üretim cookie testi güvenilen proxy ile Secure bayrağını ve güvenilmeyen yönlendirme başlığının yok sayılmasını doğruladı. Canlı TLS altyapısı sınanmadı.
- TRUST_PROXY varsayılan olarak kapalıdır. Yalnızca tam bir güvenilen proxy geçişinde 1 kullanılmalı. Proxy iletilen başlıkları kendisi yazmalı ve doğrudan erişim kapatılmalı. Hız sınırı da süreçler arasında paylaşılmalı. Bkz. [Express oturumları](https://expressjs.com/en/resources/middleware/session/) ve [proxy yapılandırması](https://expressjs.com/en/guide/behind-proxies.html).
- Yerel ve uzak main inceleme sırasında 7034769 ile eşleşti. Git dosya listesi, yerel geçmişteki hassas dosya adları ve yaygın anahtar kalıpları kontrol edildi. Gerçek .env, SQLite, özel anahtar veya geçici test çıktısı tespit edilmedi. GitHub yönetici ayarları, gizli değer tarama uyarıları ve erişim yetkileri doğrulanmadı.
- Önceki Android kayıt ve Bitwarden giriş sonuçları geçmiş aşamalara aittir. Bu turda fiziksel cihaz, Bitwarden ve ekran okuyucu denenmedi. Önceki Bitwarden ikinci anahtar denemesi başarılı değildi. Canlı sunumdan önce seçilen gerçek sağlayıcılarla kayıt, giriş, ikinci anahtar ve çıkış provası ile ekran okuyucuda form, odak ve bildirim kontrolü önerilir.
