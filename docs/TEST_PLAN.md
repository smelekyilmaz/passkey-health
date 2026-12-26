# Test Planı

## Güncel sonuç ve çalıştırma

```sh
npm test
```

26 Aralık 2026'da **287/287** test geçti. `.env` içinde en az 32 baytlık `SESSION_SECRET` bulunmalıdır. Testler bellek veya geçici dosya veritabanı kullanır.

Aşağıdaki aşama bölümlerindeki test sayıları ve manuel denemeler o günkü sürüme aittir. Güncel sürüm gerçek Bitwarden, fiziksel cihaz veya ekran okuyucuyla denenmedi. Safari uygulamasında hiç deneme yapılmadı.

Aşama 8C'den sonra şunlar eklendi:

- Yerel HTTP'de `upgrade-insecure-requests` gönderilmez, HTTPS'te gönderilir.
- Art arda 20 giriş kabul edilir. 10 başarısız doğrulama veya 40 başlatmadan sonra 429 döner.
- Hasta aynı saate ikinci randevu alamaz. Eş zamanlı istek, iptal, 005 şemasından yükseltme ve çakışan eski kayıt sınanır.
- Randevu durumlarının 70 geçiş birleşimi, sahiplik ve rol sınırları, dolu, geçmiş ve mesai dışı saate taşıma, eş zamanlı onay, geri çekme ve taşıma sınanır.
- 007 migration’ı temiz kurulumda ve örnek verili 006 şemasından yükseltmede sınanır.
- Hafta sonu, tatil ve 60 gün sınırı, kapalı saat ve gün, dolu saati ve başka doktorun saatini kapatma reddi, randevu nedeninin gizliliği, eş zamanlı kapatma, randevu ve taşıma sınanır. Tarihler sabit bir saate bağlıdır, sonuç testin çalıştığı güne göre değişmez.
- 008 migration’ı temiz kurulumda ve örnek verili 007 şemasından yükseltmede sınanır.
- Passkey kaldırılınca ilgili oturumların 401 alması, diğer Passkey'lerin oturumlarının ve mevcut oturumun açık kalması, sahiplik, CSRF ve Origin sınırları, gerçek oturum kimliğinin gizliliği, eş zamanlı kapatma ve istek, süre sınırları ve temizlik sınanır. Her koruma geçici bir kopyada geri alındığında ilgili test başarısız oldu.
- 009 migration’ı temiz kurulumda ve örnek verili 008 şemasından yükseltmede sınanır.
- Geçersiz ücret, hastanın ücret değiştirme denemesi, istemciden gelen sahte ücret, ücret değişince eski randevunun korunması, başka doktorun ve tamamlanmamış randevunun ödeme işareti, başkasının ayrıntısı ve `.ics` dosyası, `.ics` kaçışları ve seed'in diğer doktorlara dokunmaması veritabanı sonucuyla birlikte sınanır.
- 010 migration’ı temiz kurulumda ve örnek verili 009 şemasından yükseltmede sınanır.
- Her randevu olayının doğru kişiye tek bildirim göndermesi, başkasının bildirimini görme ve okuma denemesi, eş zamanlı onay ve geri çekmede tek kayıt, yazma hatasında randevu, hareket ve bildirimin birlikte geri alınması, bildirimde neden, bölüm ve ücret bulunmaması, otomatik yenilemenin oturum ve cookie süresini uzatmaması sınanır.
- 011 migration’ı temiz kurulumda ve örnek verili 010 şemasından yükseltmede sınanır.
- Ay sınırında Türkiye saati, haftaların ayı eksiksiz kapsaması, ücret toplamları, başka doktorun verisinin karışmaması, hastanın özet ve not uçlarına erişememesi, başka doktorun notunu okuma ve değiştirme denemesi, 500 karakter sınırı ve notun hastaya dönen yanıtlarda, bildirimde, harekette ve logda bulunmaması sınanır. Tarihler sabittir.
- 012 migration’ı temiz kurulumda ve örnek verili 011 şemasından yükseltmede sınanır.
- Başkasının favorisi ve bekleme kaydı, boş saat varken ve kapalı, geçmiş veya 60 günden sonraki güne listeye girme, her açılma yolunda tek bildirim, hata durumunda bildirimin ve işlemin birlikte geri alınması, puan sınırları, tamamlanmamış veya başkasının randevusunu puanlama, doktor yanıtlarının puandan önce ve sonra aynı kalması, 3 puan eşiği, tanıtım sınırları ve seed'in diğer doktorlara dokunmaması sınanır. Tarihler sabittir.
- 013 migration’ı temiz kurulumda ve örnek verili 012 şemasından yükseltmede sınanır.
- Örnek veri komutunun hafta içi, hafta sonu ve tatil öncesinde klinik kurallarına ve hareket sırasına uyması, tekrar çalışınca kopya oluşturmaması, dolu ve kapalı saatleri atlaması, ücret boşken ve üretimde yazmadan durması, temizlemenin gerçek kayıtları olduğu gibi bırakması sınanır.
- Hastanın başkasının randevusunu taşıması, başlamış veya kapanmış randevuyu taşıması, başarısız ve eş zamanlı taşımada eski randevunun kalması, taşınmış talebin eski saatle onaylanamaması, öğle arasının 11.30, 12.00, 12.30 ve 13.00 sınırları, "Gelmedi" geçişleri, puan ve ücret dışında kalması, hatırlatmanın eş zamanlı okumada da tek oluşması, Genel bakış ve Hesap güvenliği verisinin yalnızca sahibine dönmesi sınanır. Tarihler sabittir.
- 014 migration’ı temiz kurulumda ve örnek verili 013 şemasından yükseltmede sınanır.
- Çıkış yalnızca oturum sahibine tek olay yazar. Olay yazılamazsa oturum yine kapanır.
- Bu değişiklikler Chromium'da sanal doğrulayıcı ve geçici veritabanıyla da denendi. Sayfaların yüklenmesi ayrıca WebKit motorunda kontrol edildi.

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
- Chrome DevTools Protocol sanal authenticator ile kayıt→giriş→session E2E geçer; bu ilk denemede test betiği credential'ı açıkça belirtir. Sonraki aşamalarda boş `allowCredentials` listesi kullanılır.
- MacBook Chrome + Bitwarden gerçek discoverable giriş manuel doğrulandı; Android Chrome gerçek kayıt testi ayrı tutulur.

## Aşama 4 — Oturum ve roller

81/81 otomatik test geçti. Bitwarden ile kayıt, giriş ve oturum manuel doğrulandı. İzole CDP testinde sanal authenticator ile hasta erişimi, doktor erişiminin reddi ve güvenli çıkış doğrulandı. Girişte authenticated=true, profil ve hasta 200, doktor 403 döndü. Çıkış 204 sonrasında authenticated=false oldu ve üç korumalı uç da 401 döndürdü. Supertest eski cookie ile erişimin reddedildiğini doğruladı.

- Otomatik testlerde eski cookie, anonim erişim, rol değişimi, silinen kullanıcı, kayıt sırasında doctor talebi, yanlış origin ve eksik veya yanlış CSRF reddedilir. Sanal saat ile 30 dakika hareketsizlik ve etkin kullanımda 8 saat sınanır.
- Üretim cookie testi için `NODE_ENV=production EXPECTED_ORIGIN=https://localhost node --test tests/secure-cookie.test.js` çalıştırılır.
- CDP ile ayrı bellek DB üzerinde keşfedilebilir CTAP2 sanal authenticator kullanılır. Kayıt 201, giriş 200, authenticated=true, profil ve hasta 200, doktor 403, çıkış 204, authenticated=false ve korumalı uçlar 401 beklenir.
- Manuel Bitwarden testi için Chrome ile http://localhost:3000/login.html açılır. Kayıtlı Passkey seçilir. Hesabım sayfasında ad ve rol kontrol edilir. Güvenli çıkıştan sonra /account.html tekrar açıldığında giriş sayfasına dönülmelidir. Token ve cookie kaydedilmez. Bu test CDP ve verifier stub testlerinden ayrı raporlanır.

## Aşama 5 — Geçiş anahtarı yönetimi

93/93 otomatik test geçti. 12 yeni HTTP testi imza doğrulayıcıları için stub kullanır. Oturum, sahiplik, rol bağımsız kullanıcı izolasyonu, ad doğrulaması, yanlış origin/CSRF, challenge, işlem yetkisi, tekrar kullanım, duplicate credential ve olay yazma hatasında rollback sınanır. İki ayrı oturumdan eş zamanlı kaldırmada bir 204, bir 409 ve tek kayıt beklenir. Migration testi geçmiş olayın kimliği ve zamanının korunduğunu denetler.

### İzole CDP testi — geçti

İzole bellek veritabanında iki ayrı sanal doğrulayıcıyla CDP testi geçti. İkinci anahtar eklendi (201), yeniden adlandırıldı (204) ve girişte kullanıldı (200). Kaldırma sonrasında (204) silinen anahtarla giriş reddedildi (400). İlk anahtarla giriş başarılı oldu (200).

1. Bellek DB ile localhost üzerinde CTAP2, resident key ve kullanıcı doğrulaması etkin bir sanal USB doğrulayıcıyla kayıt ve giriş yap.
2. Ekleme için ilk anahtarla yeniden doğrula. İlk doğrulayıcının otomatik katılımını kapatıp ikinci bir sanal platform doğrulayıcısı ekle. Kaydı tamamla ve adını değiştir.
3. 360 piksel genişlikte yatay taşma olmadığını denetle. Çıkış yap, ikinci anahtarla gir ve ikinci anahtarı yeniden doğrulayarak kaldır.
4. Son anahtarın kaldırma düğmesi devre dışı kalmalı. Çıkıştan sonra silinen anahtarla giriş 400 dönmeli. İlk doğrulayıcıyı tekrar etkinleştirip onunla girişin 200 döndüğünü ve tek kayıt kaldığını doğrula.

### Bitwarden manuel denemesi — ikinci anahtar oluşturulamadı

Bitwarden, aynı hesap için mevcut bir geçiş anahtarı bulunduğundan ikinci anahtarın oluşturulmasına izin vermedi. Farklı bir sağlayıcıyla manuel ekleme testi yapılmadı. Mevcut credential kayıtlarını dışlayan `excludeCredentials` ayarı korundu.

### Farklı sağlayıcıyla manuel test adımları — uygulanmadı

http://localhost:3000/login.html üzerinden Bitwarden ile giriş yap. Geçiş Anahtarlarım bölümünde mevcut kaydı koru. Bitwarden ile yeniden doğrula ve yeni anahtarı farklı bir sağlayıcıya veya güvenlik anahtarına kaydet. İkinci anahtarı yeniden adlandır, çıkış yapıp onunla giriş yap. Yalnızca yeni test kaydını kaldır. Sağlayıcıdaki kopyanın kalabildiğini, bu kopyayla yeni giriş yapılamadığını ve ilk Bitwarden anahtarının çalıştığını kontrol et. Gizli yanıtları ve token’ları kaydetme.

## Aşama 6 — Klinik randevuları

108/108 test geçti. Önceki 93 teste 14 HTTP testi ve bir migration testi eklendi. HTTP testleri bellek DB, kontrollü saat ve giriş imza doğrulayıcısı için stub kullanır. Eski doktor ve hasta rollerinin korunması, uzmanlık, geçmiş ve mesai dışı saatler, liste izolasyonu, başka hesaba erişim, rol ve kimlik sahteciliği, SQL girdileri, oturum, CSRF, origin ve durum geçişleri denetlenir. İki farklı hastanın aynı doktor ve saate eş zamanlı isteklerinde bir 201, bir 409 ve tek kayıt beklenir. İptal saati yeniden açar.

### İzole Chromium CDP — geçti

1. Bellek DB ve ayrı tarayıcı oturumlarında iki kurgusal hesabı sanal CTAP2 doğrulayıcılarla kaydet. Doktor hesabının ilk girişini doğrulayıp çıkış yap. İzole DB üzerinde yerel olarak doctor rolünü ve Kardiyoloji uzmanlığını ata.
2. Test saatini 10 Haziran 2030 Türkiye saatiyle 08.59 olarak ayarla. Hasta Passkey ile giriş yapar, uzmanlık, doktor ve 09.00 saatini seçer. Oluşturma 201 döner ve kartta Planlandı görünür.
3. Doktor Passkey ile giriş yapar ve günlük listesinde hastanın kaydını görür. Başlamadan önce tamamlama düğmesi bulunmaz. Test saatini 09.01’e ilerlet, listeyi yenile ve tamamlamayı onayla. Sunucu 204 döner.
4. Hasta listesini yenilediğinde Tamamlandı görünür. Hasta görünümü 375 pikselde, doktor görünümü 1280 pikselde yatay taşma açısından denetlendi. SQLite bütünlük ve dış anahtar kontrolleri geçti.
5. Ayrı bellek DB ile iki anahtarlı Aşama 5 CDP akışı yeniden geçti. Aşama 6 için fiziksel cihaz veya Bitwarden ile manuel test yapılmadı.

## Aşama 7 — Erişilebilir arayüz ve güvenlik geçmişi

112/112 otomatik test geçti. Yeni dört test oturumsuz ve çıkış sonrası erişimi, başka hesap ve anonim olayların dışlanmasını, yanıt alanlarını, sıralamayı, 50 kayıt sınırını, boş geçmişi ve POST reddini kapsar.

- İzole SQLite ile Chromium CDP üzerinde hasta ve doktor için ayrı sanal CTAP2 anahtarları kullanıldı. Kayıt, giriş, randevu oluşturma, doktorun tamamlaması ve hastanın güncel durumu görmesi doğrulandı. İki anahtarlı ekleme, yeniden adlandırma, silme ve silinen anahtarla girişin reddi tekrar sınandı.
- Anahtar adına HTML içeren bir deneme metni kaydedildi. Tarayıcı metni olduğu gibi gösterdi ve ek bir img öğesi oluşturmadı. Mevcut CSRF, origin ve sahiplik testleri geçti.
- Ana sayfa, giriş, kayıt, hasta, doktor, anahtarlar ve geçmiş için 320, 375, 768, 1024 ve 1440 piksel genişlikler kontrol edildi. Sayfa genişliği, Tab ile görünür odak ve axe-core otomatik WCAG taramasında ihlal saptanmadı. Test araçları proje dışındaki geçici dizinde çalıştırıldı.
- Gerçek ekran okuyucu, fiziksel cihaz ve gerçek Passkey sağlayıcısıyla bu aşamada manuel test yapılmadı. Otomatik kontroller tam erişilebilirlik uygunluğu garantisi vermez.

## Henüz kapsanmayan senaryolar

- Ortam ayarlarının eksik/hatalı değerlerde açık hata vermesi.
- Tarayıcı JavaScript'i için `npm test` içinde çalışan testler.
- Gerçek imzayla başarılı kayıt; mevcut kayıt testleri başarılı sonucu taklit eder.
- Gerçek ekran okuyucuyla form hataları, menü odak sırası ve iletişim kutularının okunması.
- Güncel sürümde Chrome ve gerçek Passkey sağlayıcısıyla kayıt, giriş ve Passkey yönetimi.

## Aşama 7B — 21 Aralık 2026

112/112 test geçti. npm audit açık bildirmedi. Chromium üzerinde 7 ekran × 320, 375, 768, 1024 ve 1440 px için sayfa taşması sıfırdı. axe-core WCAG A/AA etiketli taramalarda ihlal bildirmedi. Marka bağlantısından Tab ile sonraki odağın görünürlüğü kontrol edildi. Doktor düğmesinin 320 px genişlikte satırı kapladığı, hasta iptal düğmesinin 1024 px genişlikte sağa hizalandığı ölçüldü.

Bellek içi SQLite ve sanal CTAP2 ile kayıt, giriş, randevu oluşturma, tamamlama, hasta tarafında sonucu görme ve anahtar adı değişikliği geçti. Birleşik koşuda giriş sınırı 429 verdi. Ayrı sunucuda ikinci anahtar ekleme, yeniden adlandırma, giriş, kaldırma, silinen anahtarın reddi ve ilk anahtarla giriş geçti. Fiziksel cihaz, Bitwarden ve ekran okuyucu bu turda denenmedi.

## Aşama 8 — Nihai doğrulama

112 mevcut test, 6 imzalı sentetik giriş senaryosu ve 1 hata gizliliği testi geçti. Üretim cookie testi ayrıca çalıştırıldı. İki bağımsız CDP koşusu ve SQLite sonuçları [nihai incelemede](FINAL_SECURITY_REVIEW.md) yer alır. Gerçek cihaz, Bitwarden ve ekran okuyucu bu turda denenmedi.

## Aşama 8C — Davetli doktor kaydı

125/125 otomatik test geçti. Altı yeni HTTP testi mevcut kayıt doğrulayıcı taklidini kullanır. Davet gizliliği, geçersiz ve eksik bilgi, başlangıçta ve doğrulama sırasında süre aşımı, tekrar kullanım, iki ayrı oturumun yarışması, doğrulama ve yazma hatalarında geri alma, hasta rolünün korunması sınandı. CLI ayrı geçici SQLite dosyasında terminalden çalıştırıldı ve saklanan özet kontrol edildi.

İzole Chromium CDP ve sanal CTAP2 ile davetli doktor ve hasta kayıtları 201, ortak girişler 200 döndü. Uzmanlık ve doktor seçimi, randevu oluşturma, iptal, tekrar alma, doktorun tamamlaması ve hastanın sonucu görmesi geçti. SQLite bütünlük ve dış anahtar kontrolleri geçti. İki formda 320, 375, 768, 1024 ve 1440 px için yatay taşma ve otomatik axe ihlali görülmedi. Gerçek Bitwarden, fiziksel cihaz ve ekran okuyucu bu turda denenmedi.
