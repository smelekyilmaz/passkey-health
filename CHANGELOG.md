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

## Aşama 3 - Parolasız WebAuthn authentication

- Discoverable credential için `/api/auth/login/options` ve `/api/auth/login/verify` endpoint'leri eklendi.
- Gerçek SimpleWebAuthn authentication options/verifier, stored credential, userHandle, counter, last-used ve LOGIN_SUCCESS doğrulaması uygulandı.
- Session regeneration, authenticated session ve `/api/auth/session` endpoint'i eklendi.
- Ayrı authentication challenge service, CSRF, origin, rate limit ve güvenli hata davranışı korundu.
- Login UI, ana/kayıt sayfası bağlantıları ve 13 authentication otomatik testi eklendi.
- İzole CDP E2E kayıt→giriş→session testi başarılı oldu.
- MacBook Chrome + Bitwarden üzerinde gerçek discoverable Passkey giriş ve authenticated session tamamlandı.
- Android Chrome gerçek Passkey kaydı ile Bitwarden giriş testi ayrı manuel doğrulamalar olarak belgelenmiştir.

## Aşama 4 - Oturum ve yetkilendirme

81/81 otomatik test geçti. Bitwarden ile kayıt, giriş ve oturum manuel doğrulandı. İzole CDP testinde sanal authenticator ile hasta erişimi, doktor erişiminin reddi ve güvenli çıkış doğrulandı.

- Oturum yenileme korundu. Hareketsizlik sınırı 30 dakika, mutlak sınır 8 saat oldu.
- 002 migration'ı, hasta ve doktor erişim kontrolleri, yerel doktor hazırlama komutu eklendi.
- Hesabım sayfası, korumalı profil ve origin ile CSRF denetimli çıkış eklendi.

## Aşama 5 - Geçiş anahtarı yönetimi

- Hesabım sayfasına güvenli listeleme, ekleme, ad değiştirme ve onaylı kaldırma eklendi.
- Ekleme ve kaldırma için ayrı WebAuthn doğrulaması ve 60 saniyelik tek kullanımlık işlem yetkisi eklendi.
- Son kayıt eş zamanlı silmeye karşı korunuyor. Girişte doğrulanan kayıt, kullanım bilgileri yazılmadan önce tekrar kontrol ediliyor.
- 003 migration’ı eski olayları koruyarak PASSKEY_FAILED olayını ekler.
- 93/93 otomatik test ve iki sanal doğrulayıcılı CDP testi geçti. npm audit açık bildirmedi.
- Bitwarden, aynı hesap için mevcut bir geçiş anahtarı bulunduğundan ikinci anahtarın oluşturulmasına izin vermedi. Farklı bir sağlayıcıyla manuel ekleme testi yapılmadı.

## Aşama 6 - Hasta ve doktor panelleri

- Hesabım sayfasında role göre randevu oluşturma, günlük ve yaklaşan kayıtları inceleme, geçmiş, iptal ve tamamlama eklendi.
- 004 migration’ı doktor uzmanlığını, randevuları ve aynı doktorun aynı saate iki planlı kayıt almasını engelleyen indeksi ekler.
- Oturum, rol, sahiplik, origin, CSRF, zaman ve durum kontrolleri sunucuda uygulanır. Yerel doktor komutu isteğe bağlı uzmanlık alır.
- 108/108 otomatik test geçti. npm audit açık bildirmedi. İzole Chromium CDP testlerinde sanal doğrulayıcılarla iki rolün randevu akışı ve iki Passkey yönetimi doğrulandı. Gerçek sağlayıcıyla Aşama 6 manuel testi yapılmadı.

## Aşama 7 - E-sağlık arayüzü ve güvenlik geçmişi

- Ana sayfa, giriş, kayıt ve hesap ekranları ortak tipografi, yerel SVG ikonları ve duyarlı düzenle yenilendi. Hasta ve doktor özetleri, anahtar uyarıları ve klavye odağı iyileştirildi.
- GET /api/auth/security-events oturum sahibinin son 50 kayıtlı olayını tür ve zaman alanlarıyla sunar.
- 112/112 test geçti. npm audit proje bağımlılıklarında açık bildirmedi. İki CDP akışı ve beş genişlikte 35 görünüm kontrol edildi.


## Aşama 7B — 21 Aralık 2026

Başarı bildirimleri birleştirildi. Son anahtar uyarısı kaldırma düğmesinin altına taşındı. Anahtar tarihleri hizalandı. Randevu eylemlerinin yerleşimi, Türkçe tarih açıklaması ve hesap oluşturma simgesi güncellendi.

## Aşama 8 — 21 Aralık 2026

500 hatalarında ham hata nesnesinin günlüğe yazılması önlendi. İmzalı WebAuthn giriş senaryoları ve hata gizliliği testiyle 119/119 test geçti. İzole klinik ve iki anahtarlı CDP akışları ile üretim sınırlamaları belgelendi.

## Aşama 8C — 21 Aralık 2026

Hasta ve doktor kayıt seçenekleri ayrıldı. Yerel rol değiştirme betiği 30 dakikalık tek kullanımlık davet üretir. Migration 005 davet özetlerini saklar. Doktor kaydı WebAuthn doğrulamasıyla birlikte tamamlanır. 125/125 otomatik test ve izole CDP kayıt, giriş ve randevu akışları geçti.

## Safari yerel çalışma düzeltmesi — 25 Aralık 2026

Yerel HTTP geliştirme ortamında CSP'deki upgrade-insecure-requests yönergesi kaldırıldı. Bu yönerge WebKit'te localhost üzerindeki CSS ve JavaScript dosyalarının yüklenmesini engelliyordu. HTTPS ortamlarında yönerge korunur, diğer güvenlik başlıkları değişmedi. İki test eklendi, 127/127 test geçti. Kontrol WebKit motoruyla yapıldı, Safari uygulamasında denenmedi.

## Giriş hız sınırı düzeltmesi — 25 Aralık 2026

Giriş başlatma ve doğrulama istekleri ayrı sayılır. IP başına 15 dakikada 40 başlatma ve 10 başarısız doğrulama sınırı vardır. Başarılı girişler doğrulama sınırını tüketmez. Önceki ortak sınır yalnızca 5 girişe izin veriyordu. Kayıt sınırı değişmedi. Üç test eklendi, 130/130 test geçti.

## Hasta randevu çakışması düzeltmesi — 25 Aralık 2026

Hasta aynı başlangıç zamanında yalnızca bir planlanmış randevu alabilir. Kural serviste ve migration 006 ile veritabanında uygulanır. Çakışmada 409 ve Türkçe mesaj döner. İptal edilen randevunun saati yeniden alınabilir. Testler eklendi, 135/135 test geçti.

## Çıkış olayı düzeltmesi — 25 Aralık 2026

Başarılı çıkış, oturum sahibinin güvenlik geçmişine "Çıkış yapıldı" olarak kaydedilir. Oturumsuz veya reddedilen istek olay üretmez. Olay yazılamazsa oturum yine kapanır ve sunucu ayrıntısız bir hata iletisi loglar. Yeni migration gerekmedi. Üç test eklendi, 138/138 test geçti.

## Belge güncellemesi — 25 Aralık 2026

README ve teknik belgeler güncel kodla karşılaştırıldı. Mimari belgesi yenilendi. Kurulum, ortam değişkenleri, doktor daveti, hız sınırları, test sayısı ve bilinen sınırlamalar düzeltildi. Kod değişmedi.

## Yeni menü ve ayarlar — 25 Aralık 2026

Hasta menüsü Randevu al, Randevularım ve Ayarlar, doktor menüsü Randevular ve Ayarlar olarak düzenlendi. Randevular Yaklaşan ve Geçmiş sekmelerine ayrıldı, geçmişe durum filtresi eklendi. Geçiş anahtarları ve güvenlik geçmişi Ayarlar altına taşındı, eski bağlantılar yeni bölümlere yönlenir. Ana sayfa randevu almayı öne çıkarır. Giriş ve kayıt metinleri kısaltıldı. Sunucu, WebAuthn akışı ve veritabanı değişmedi. 138/138 test geçti.

## Bölümler, doktorlar ve profil — 25 Aralık 2026

`npm run demo:seed` komutu 12 bölümde 36 kurgusal doktor ekler. Doktorlar gerçek kişi değildir, Passkey'leri yoktur ve giriş yapamazlar. Randevu al ekranı bölüm, doktor, gün ve saat, onay adımlarına ayrıldı, bölüm ve doktor araması eklendi. Doktor kartı en yakın uygun saati gösterir. Profilde ad ve doktor uzmanlığı görünür. Ana sayfa bölüm adlarını girişsiz `/api/departments` ucundan alır. Yeni migration gerekmedi. Dokuz test eklendi, 147/147 test geçti.

## Randevu talebi ve onayı — 25 Aralık 2026

Randevular talep olarak başlar, doktor onaylar veya reddeder. Doktor başlamamış randevuyu iptal edebilir veya boş bir saate taşıyabilir, hasta bekleyen talebini geri çekebilir. Neden ve eski saat hastaya gösterilir. Bekleyen talepler saati dolu tutar, saati geçen talep "Süresi doldu" görünür. Kurgusal demo doktorları otomatik onaylar. Migration 007 randevu tablosunu eski kayıtları koruyarak yeniler, ardından `npm run demo:seed` yeniden çalıştırılmalıdır. 166/166 test geçti.

## Doktor takvimi ve klinik kuralları — 25 Aralık 2026

Doktor menüsüne günlük ve haftalık Takvim eklendi. Doktor boş saatini veya gününü kapatıp açabilir, randevu işlemlerini takvimden yapabilir. Klinik hafta sonu ve yedi sabit resmî tatilde kapalıdır, randevu en fazla 60 gün sonrasına alınır. Kapalı günler nedeniyle görünür ve seçilemez. Hasta isteğe bağlı randevu nedeni yazabilir. Kurallar sunucuda uygulanır, eski randevular korunur. Dinî bayramlar takvimde yoktur. Migration 008 kapalı saatler tablosunu ve randevu nedeni sütununu ekler. 19 test eklendi, 185/185 test geçti.

## Oturum güvenliği — 25 Aralık 2026

Passkey kaldırılınca onunla açılmış diğer oturumlar hemen sonlanır, işlemi yapan oturum açık kalır. Giriş ve güvenlik ekranına Açık oturumlar bölümü eklendi. Kullanıcı tek bir oturumu veya diğerlerinin tamamını kapatabilir. Kapatılan veya süresi dolan oturumda giriş sayfası nedeni açıklar. Süresi geçen oturum kayıtları dakikada bir temizlenir. Süre sınırları, CSRF ve Origin korumaları değişmedi. Migration 009 üç yeni güvenlik olayı türü ekler. 17 test eklendi, 202/202 test geçti.

## Muayene ücreti ve randevu ayrıntısı — 25 Aralık 2026

Doktor muayene ücretini profilinden belirler. Ücret talep anında randevuya kaydedilir ve sonradan değişmez. Ücret bu sırada değiştiyse hasta yeni ücreti görüp yeniden onaylar. Randevuya tıklayınca ayrıntı açılır, fiş yazdırılabilir ve planlanmış randevu takvime eklenebilir. Doktor tamamlanan ücretli randevuyu ödendi olarak işaretler ve geri alabilir. Gerçek ödeme ve kart bilgisi yoktur. `demo:seed` kendi kurgusal doktorlarına ücret yazar. Migration 010 ücret ve ödeme sütunlarını ekler, eski kayıtlar "belirtilmedi" sayılır. 12 test eklendi, 214/214 test geçti.

## Bildirimler ve randevu hareketleri — 26 Aralık 2026

Üst çubuğa okunmamış sayısını gösteren bildirim düğmesi eklendi. Hasta onay, ret, doktor iptali ve saat değişikliğini, doktor yeni talep veya randevuyu, geri çekilen talebi ve hasta iptalini görür. İşlemi yapan kişiye bildirim gitmez. Bildirime tıklayınca randevu ayrıntısı açılır. Ayrıntıdaki Hareketler bölümü işlemi, zamanı ve yapan rolü gösterir. Bildirimlerde randevu nedeni, ret veya iptal nedeni ve bölüm bulunmaz. Otomatik yenileme 30 dakikalık hareketsizlik süresini uzatmaz. Migration 011 iki tablo ekler, eski randevular için geçmiş uydurmaz. 15 test eklendi, 229/229 test geçti.

## Doktor paneli — 26 Aralık 2026

Doktor girişinde Özet ekranı açılır: bugünkü randevular, onay bekleyen talep sayısı ve sıradaki randevu. Seçilen ay için tamamlanan, planlanan, iptal ve ret sayıları, ödenen ve ödenmeyi bekleyen ücretler ve haftalık çubuk grafik gösterilir. Hesaplar sunucuda, Türkiye saatine göre ve yalnızca oturumdaki doktorun verisiyle yapılır. Randevu ayrıntısında doktor, hastanın kendisiyle önceki randevularını görür ve 500 karaktere kadar not yazabilir. Not hastaya hiçbir yerde gösterilmez. Migration 012 not tablosunu ekler. 11 test eklendi, 240/240 test geçti.

## Hasta kolaylıkları — 26 Aralık 2026

Hasta doktorları favorilerine ekler, geçmiş randevusundan aynı doktorun saatlerini açar ve dolu gün için bekleme listesine girer. Dolu günde yer açılınca listedekilere uygulama içi bildirim gider. Saat kimseye ayrılmaz. Hasta tamamlanan randevusuna 1–5 puan verir ve değiştirebilir. Ortalama en az 3 puanla görünür, doktor puanı kimin verdiğini göremez. Doktor deneyim yılını ve kısa bilgisini profilinden düzenler. `demo:seed` kendi kurgusal doktorlarına kurgusal tanıtım yazar, puan eklemez. Migration 013 üç tablo ve iki sütun ekler, bildirim tablosunu eski kayıtları koruyarak yeniler. Ardından `npm run demo:seed` yeniden çalıştırılmalıdır. 16 test eklendi, 256/256 test geçti.

## Sunum için örnek veri — 26 Aralık 2026

`npm run demo:visits -- <doktor kullanıcı adı>` komutu 5 kurgusal hasta ve verilen doktor için 28 kurgusal randevu ekler: 14 tamamlanmış, 2 iptal, 1 ret, 8 planlanmış ve 3 onay bekleyen. Tamamlananların 5'ine kurgusal puan yazılır. Kayıtlar klinik kurallarına uyar ve tek transaction içinde eklenir. Ücret boşsa veya ortam üretimse komut yazmadan durur, yeniden çalışınca kopya oluşmaz. `npm run demo:visits:clean` yalnızca bu hastaları ve onlara ait kayıtları siler. Migration gerekmedi. 11 test eklendi, 267/267 test geçti.

## Randevu kuralları ve hasta ana ekranı — 26 Aralık 2026

Hasta girişinde Genel bakış ekranı açılır. Hasta bekleyen veya planlanmış randevusunu aynı doktorun boş saatine taşıyabilir, elle onaylayan doktorda randevu yeniden onay bekler ve bu önceden söylenir. Randevu isterken İlk muayene veya Kontrol seçilir. Klinik 12.00–13.00 arasında öğle arasındadır, önceden alınmış randevular korunur. Doktor başlamış randevuyu "Gelmedi" yapabilir. Bölüm seçilince en erken boş saat öne çıkar. Ertesi gün randevusu olan hastaya tek hatırlatma, yeni oturum ve yeni Passkey için hesap sahibine bildirim gider. Ayarlar'a Hesap güvenliği kartı eklendi. Hasta saati değiştirdikten sonra doktor talebi eski saatle onaylayamaz. Migration 014 beş tabloyu eski kayıtları koruyarak yeniler. `demo:visits` öğle arasını atlar, muayene türü ve 1 "Gelmedi" kaydı yazar. 20 test eklendi, 287/287 test geçti.

## Görsel yenileme — 26 Aralık 2026

Bütün ekranlar lacivert ve turkuaz ortak renklerle yenilendi. Ana sayfada satır içi hastane çizimi, randevu araması, renkli bölüm kartları, en yakın dört randevu, doktor listesi, üç adım ve sık sorulan sorular bulunur. Giriş ve kayıt ekranları lacivert yan panel ve büyük Passkey düğmesi kullanır. Panellerde lacivert menü, karşılama şeridi, ikonlu sayı kartları ve belirgin en yakın randevu kartı vardır. Randevu durumları renk, ikon ve metinle ayrılır. Yüklenirken iskelet, boş ekranda küçük çizim görünür, azaltılmış hareket tercihine uyulur. Girişsiz okunan `GET /api/doctors` ucu altı alan döndürür ve dakikada 60 istekle sınırlıdır. Ana sayfadaki seçim doğrulanarak girişten sonraya taşınır. Yeni bağımlılık veya migration yoktur, CSP, WebAuthn, oturum, Origin ve CSRF kodu değişmedi. 11 test eklendi, 298/298 test geçti.

## Panel tasarımı ve profil düzenleme — 26 Aralık 2026

Yan menünün yerini beyaz üst menü aldı. Genel bakış ve Özet ekranlarında karşılama kartı, listeyi açan üç sayı kartı, en yakın randevu, bekleyen talepler ve klavyeyle gezilen aylık mini takvim var. Doktorun aylık özeti ve grafiği altta kaldı. Bütün sayfalar aynı açık renkleri kullanır, ana sayfa, giriş ve kayıttaki koyu alanlar açık dalgalı zemine çevrildi. İki rol de görünen adını, e-postasını ve 8 hazır avatar renginden birini değiştirebilir. Kullanıcı adı, rol ve uzmanlık değiştirilemez, kullanılan e-posta reddedilir, kaydedilmemiş değişiklikte uyarı çıkar. Değişiklik hesap hareketlerine değerler yazılmadan eklenir. Durum süzgeci yaklaşan randevularda da çalışır. Migration 015 avatar rengini ve profil olay türünü eski kayıtları koruyarak ekler. Yeni bağımlılık yoktur, CSP, WebAuthn, oturum, Origin ve CSRF kontrolleri değişmedi. 10 test eklendi, 308/308 test geçti.

## Panelin örnek görsele uydurulması — 26 Aralık 2026

Genel bakış ekranı örnek panel görseline göre yeniden ölçülendirildi: ince çizgili üst menü, saydam katmanlı dalgalı karşılama kartı, büyük sayılı üç kart, tarih ve saat ikonlu randevu satırları ve daire günlü takvim. Sayı sıfırsa doğal bir açıklama yazılır. En yakın randevu yalnızca varsa görünür. Takvimde gün seçilene kadar liste açılmaz. Aynı kart, satır, köşe, gölge ve düğme dili doktor ekranlarına, randevu listesine, Randevu al, Ayarlar, pencereler, giriş ve kayda taşındı. Ana sayfanın yerleşimi değişmedi. Doktor fotoğrafı yerine baş harfli avatar kullanılır, "Onay bekliyor" turuncu kaldı. Yalnızca HTML, CSS, SVG ve arayüz JavaScript'i değişti, 308/308 test geçti.
