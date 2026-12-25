# Proje Planı

Passkey Health, klinik randevu yönetimi senaryosunda gerçek WebAuthn Passkey kullanımını gösterecek dönem projesidir. Zorunlu öncelikler: Passkey kaydı, Passkey ile giriş ve credential yönetimi.

## Aşamalar

- [x] **Aşama 0 - Proje kurulumu ve temel altyapı:** Express uygulaması, ortam ayarları, health endpoint'i, başlangıç sayfası, hata yönetimi ve temel testler.
- [x] **Aşama 1 - Veritabanı mimarisi:** SQLite şeması, migration runner, repository'ler ve izole testler.
- [x] **Aşama 2 - Passkey kayıt sistemi:** Kullanıcı kaydı, WebAuthn registration challenge/doğrulama, credential saklama ve Android gerçek authenticator doğrulaması.
- [x] **Aşama 3 - Passkey giriş sistemi:** Kod, CDP E2E ve MacBook Chrome + Bitwarden gerçek discoverable giriş tamamlandı.
- [x] **Aşama 4 - Oturum ve yetkilendirme yönetimi:** Güvenli oturum, çıkış, CSRF ve erişim kontrolleri.
- [x] **Aşama 5 - Cihaz ve Passkey yönetimi:** Credential listeleme, adlandırma, kaldırma ve yeniden doğrulama.
- [x] **Aşama 6 - Kullanıcı paneli:** Hasta ve doktor panelleri ile klinik randevu yönetimi.
- [x] **Aşama 7 - Güvenlik geçmişi:** Kayıtlı hesap olaylarının gösterimi ve erişilebilir, responsive e-sağlık arayüzü.
- [x] **Aşama 8 - Nihai güvenlik ve entegrasyon testleri** — [Sonuçlar ve sınırlamalar](FINAL_SECURITY_REVIEW.md).
- [x] **Aşama 8C - Ayrı kayıt akışları** — Hasta kaydı ve tek kullanımlık davetle doktor kaydı.
- [ ] **Aşama 9 - Güvenlik kontrolleri:** Güvenlik gereksinimlerinin gözden geçirilmesi ve testleri.
- [ ] **Aşama 10 - Entegrasyon ve fonksiyon testleri:** Akışlar arası regresyon ve kabul testleri.
- [ ] **Aşama 11 - Teknik dokümantasyon:** Proje raporu ve UML diyagramları.
- [ ] **Aşama 12 - Sunum ve teslim hazırlığı:** 10–15 dakikalık sunum ve canlı demonstrasyon.

Aşama 9–12 tamamlanmadı. Aşama 8C sonrasında bulunan sorunlar 25 Aralık 2026'da düzeltildi, ayrıntılar [değişiklik günlüğündedir](../CHANGELOG.md). Android'de gerçek kayıt ve Bitwarden ile gerçek giriş ilgili aşamalardaki sürümlerde elle denendi, güncel sürümde tekrarlanmadı.
