# Proje Planı

Passkey Health, klinik randevu yönetimi senaryosunda gerçek WebAuthn Passkey kullanımını gösterecek dönem projesidir. Zorunlu öncelikler: Passkey kaydı, Passkey ile giriş ve credential yönetimi.

## Aşamalar

- [x] **Aşama 0 - Proje kurulumu ve temel altyapı:** Express uygulaması, ortam ayarları, health endpoint'i, başlangıç sayfası, hata yönetimi ve temel testler.
- [x] **Aşama 1 - Veritabanı mimarisi:** SQLite şeması, migration runner, repository'ler ve izole testler.
- [ ] **Aşama 2 - Passkey kayıt sistemi:** Kullanıcı kaydı, WebAuthn registration challenge/doğrulama ve credential saklama (gerçek authenticator doğrulaması bekleniyor).
- [ ] **Aşama 3 - Passkey giriş sistemi:** Authentication challenge/doğrulama ve başarısız giriş yönetimi.
- [ ] **Aşama 4 - Oturum ve yetkilendirme yönetimi:** Güvenli oturum, çıkış, CSRF ve erişim kontrolleri.
- [ ] **Aşama 5 - Cihaz ve Passkey yönetimi:** Credential listeleme, adlandırma, kaldırma ve yeniden doğrulama.
- [ ] **Aşama 6 - Kullanıcı paneli:** Profil ve temel kullanıcı ekranı.
- [ ] **Aşama 7 - Güvenlik geçmişi:** Giriş ve güvenlik olaylarının kaydı/gösterimi.
- [ ] **Aşama 8 - Profesyonel arayüz tasarımı:** Son responsive görsel tasarım.
- [ ] **Aşama 9 - Güvenlik kontrolleri:** Güvenlik gereksinimlerinin gözden geçirilmesi ve testleri.
- [ ] **Aşama 10 - Entegrasyon ve fonksiyon testleri:** Akışlar arası regresyon ve kabul testleri.
- [ ] **Aşama 11 - Teknik dokümantasyon:** Proje raporu ve UML diyagramları.
- [ ] **Aşama 12 - Sunum ve teslim hazırlığı:** 10–15 dakikalık sunum ve canlı demonstrasyon.

Sonraki aşama Aşama 3'tür; Aşama 2'nin gerçek authenticator doğrulaması sonrası kullanıcı onayı beklenmektedir.