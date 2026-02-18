# NEXA — Sonra Bakılacaklar (Parking Lot)

> Bu dosya: Şu an scope dışı bıraktıklarımızı / daha sonra iyileştireceklerimizi hızlıca takip etmek için.

## Çalıştırma / Stabilite
- OneDrive senkronu `.next` klasöründe kilit/EPERM sorunları çıkarabiliyor: projeyi OneDrive dışına taşımayı değerlendir.
- Yerel erişim: `localhost` için server her zaman açık olmalı; gerekirse Windows açılışında otomatik başlatma (Task Scheduler) kurulabilir.

## Tasarım / UI
- Sidebar menü linklerini kurumsal stile uygun hale getirme (hover/active state, ikon, padding, renk, tipografi).
- Teklif modal penceresinin kabını (arka plan/çerçeve/print/PDF hissi) iyileştirme.
- Teklif detayında responsive düzen: küçük ekranlarda tablo/alanların kırılımı.
- Logo/brand alanının son rötuşları (kontrast, boşluklar, farklı arka planlar).

## Güvenlik / Yetkilendirme (Supabase)
- RLS (Row Level Security) kuralları: anon key sızarsa herkesin veri görmesini engelleme.
- Auth ekleme (kullanıcı giriş/rol) ve API’lerde kullanıcı bazlı erişim.

## Üretim Yayını (Deploy)
- Her yerden erişim için `localhost` yerine gerçek bir domain/IP üzerinde yayınlama.
- Ortam değişkenleri yönetimi (`.env` / hosting secrets).

## Veri / İş Akışı
- Teklif durum akışı: durumların (draft/sent/approved/rejected/sold) net kuralları ve UI aksiyonları.
- Teklif listesinde filtre/arama/sıralama.
- Teklif çıktısı: PDF export (tasarım final olduktan sonra).
