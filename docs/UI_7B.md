# Aşama 7B görsel incelemesi

Aşama 7 galerisindeki 35 görüntü için düzeltme öncesi puanlar 10 üzerindendir. Sütunlar CSS pikseli cinsinden genişliği gösterir. Puanlar görsel değerlendirmedir. Klavye davranışı ve ekran okuyucu desteği görüntülerden anlaşılmaz.

| Ekran | 320 | 375 | 768 | 1024 | 1440 | Görsel gözlem |
|---|---:|---:|---:|---:|---:|---|
| Ana sayfa | 9 | 9 | 9 | 9 | 9 | Kalkan, logo ve ana eylem belirgin. Dar ekranda başlık okunaklı kalıyor. |
| Giriş | 9 | 9 | 9 | 9 | 9 | Tek baskın düğme ve ikincil kayıt bağlantısı kolay ayrılıyor. |
| Kayıt | 8 | 8 | 9 | 9 | 9 | Etiketler alanlarla hizalı. Telefonda form sayfanın çoğunu kaplıyor. |
| Hasta | 8 | 8 | 8 | 7 | 8 | Özet kartları ayırt ediliyor. Orta masaüstü genişliğinde iptal işlemi satırdan kopuyor. |
| Doktor | 7 | 8 | 9 | 9 | 9 | Bugünkü liste önde. En dar ekranda düğmenin solunda boşluk kalıyor. |
| Passkey | 7 | 7 | 8 | 8 | 8 | Kart başlığı belirgin. Tarihler ve silme koşulu aynı metin bloğunda sıkışıyor. |
| Güvenlik geçmişi | 8 | 8 | 8 | 8 | 8 | Zaman ve olay başlıkları ayrılıyor. İki olay aynı simgeyi taşıyor. |

Lacivert başlıklar, turkuaz eylemler, açık kartlar ve ortak simge dili klinik portal sunumuna uygun. Mobilde iki satırlı menü etiketleri okunuyor. Kritik görsel sorun görülmedi.

| Ekran | Genişlik (px) | Sorun | Önerilen düzeltme | Öncelik |
|---|---|---|---|---|
| Hasta ve Passkey | Tümü | Başarı metni tek başına arada kalıyor | Onay simgeli ortak durum kutusu kullan | Önemli |
| Hasta | 1024 | İptal düğmesi alt satırın soluna düşüyor | Satır sarıldığında sağa hizala | Önemli |
| Hasta | Tümü | Kartta 10 Haziran, alanda 06/10/2030 görülüyor | Seçimi Türkçe ay adıyla da göster | Önemli |
| Doktor | 320 | Tamamlama düğmesi ayrı satırda kısmi genişlikte | Satır genişliğine yay | Önemli |
| Passkey | Tümü | Kaldır ile uyarı arasında üç bilgi satırı var | Uyarıyı düğmelerin altına taşı | Önemli |
| Passkey | Tümü | Tarih değerleri farklı noktalardan başlıyor | Etiket ve değerleri sütunlara ayır | Önemli |
| Geçmiş | Tümü | Kayıt ve giriş aynı kalkanla gösteriliyor | Kayıtta kullanıcı simgesi kullan | İsteğe bağlı |
| Oturum içi ekranlar | Tümü | 2030 tarihi sunumda kafa karıştırabilir | Ayrı, güncel tarihli demo kullan | Önemli |

Orijinal CDP betiği ui.cjs içinde Date saati 10 Haziran 2030 08.59'a sabitleniyor ve iki dakika ilerletiliyor. Sunum kopyası 21 Aralık 2026 tarihini ve kurgusal hesapları kullanır. Tarayıcının yerel tarih denetimi ortama göre değişebilir. API değeri YYYY-MM-DD olarak kalır.
