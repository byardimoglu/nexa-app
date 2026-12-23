# NEXA — Durum (Yapılanlar / Yapılacaklar)

Tarih: 2026-01-28

> Bu dosya: Bugüne kadar ne yaptık, sırada ne var, net görünür olsun diye.

## Yapılanlar ✅
- Next.js (App Router) + TypeScript + Tailwind proje iskeleti kuruldu.
- Supabase bağlantısı eklendi:
  - `.env.local` ile `NEXT_PUBLIC_SUPABASE_URL` ve `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  - Supabase client helper’ları
  - Health endpoint: `/api/health/supabase`
- API route’ları oluşturuldu (liste/okuma):
  - `/api/customers`, `/api/vehicles`, `/api/dealers`
  - `/api/offers` (liste; müşteri+araç bilgisi ile zengin)
  - `/api/offers/[id]` (detay; müşteri+araç + bayi listesi + bayi fiyatları)
  - `/api/offers/[id]/dealer-prices` (POST: bayi fiyatlarını kaydet, hesapları güncelle)
  - `/api/offer-dealer-prices`, `/api/vehicle-prices`, `/api/revenue`
- Teklif hesaplama kuralı uygulandı: `calcOffer()`
  - Referans fiyat (müşteri fiyatı varsa o, yoksa en yüksek bayi)
  - Danışmanlık: `(referans - min) * %20`
  - Toplamlar: araç adedi ile çarpım; net avantaj vb.
- Teklifler sayfası “temiz liste/tablo” formatına getirildi:
  - Durum / Teklif No / Tarih / Müşteri / Araç Adedi / Araç Bilgisi
  - Teklif No tıklanınca detay açılıyor
- Teklif detayı “küçük pencere (modal)” içinde açılacak şekilde eklendi.
- Teklif detay ekranı kurumsal/PDF-benzeri düzene getirildi:
  - Bölümler: müşteri bilgileri, araç bilgileri, teklif tablosu, değerlendirme özeti
  - Sabit iletişim bilgileri + “Bilgilendirme Notu” eklendi
- Tasarım iyileştirme:
  - `OfferDetail.module.css` ile kurumsal tema
  - Yeni logo entegre edildi (sidebar + dashboard + teklif ekranı)
  - Mavi arka planlarda okunurluk için logo “beyaz badge” içinde gösteriliyor
- Yerel URL’nin stabil çalışması için:
  - Port 3000 sabitlendi (`npm run dev`, `npm run start`)
  - Scriptler eklendi: `scripts/start-local.ps1`, `scripts/stop-local.ps1`, `scripts/status-local.ps1`

- Araç fiyatları için günlük sync altyapısı eklendi:
  - GitHub Actions: `.github/workflows/vehicle-prices-sync.yml` (TR saatiyle ~08:30)
  - Endpoint: `POST /api/vehicle-prices/sync` (opsiyonel `x-sync-key` ile kilitli)
  - Tamamlama endpoint’i: `POST /api/vehicle-prices/fill-missing` (gün içinde eksik araçları tamamlamak için)

## Yapılacaklar ⏳
### P0 — Temel CRUD / İş Akışı (Henüz Yok)
- Müşteri kaydetme/düzenleme (DB’ye yazma)
  - API: `/api/customers` için `POST` (create) ve gerekirse `PATCH/PUT` (update)
  - UI: `/customers` sayfasına “Yeni müşteri” formu
- Araç kaydetme/düzenleme (DB’ye yazma)
  - API: `/api/vehicles` için `POST` + gerekirse `PATCH/PUT`
  - UI: `/vehicles` sayfasına “Yeni araç” formu
- Teklif oluşturma (DB’ye yazma)
  - API: `/api/offers` için `POST` (create)
  - UI: `/offers` sayfasında “Yeni teklif oluştur” akışı (müşteri + araç + adet)
- Araç fiyatlarını DB’ye aktarma / yönetme
  - API: `/api/vehicle-prices` için `POST` (manuel giriş veya import)
  - UI: fiyat yönetimi ekranı (formatı netleştirince)

### P1 — Güvenlik
- Supabase güvenlik:
  - RLS kuralları + auth/rol bazlı erişim
- Menü/UI son rötuş:
  - Sidebar link stilleri (active state, hover, spacing)
  - Modal kabı ve genel kurumsal tasarım bütünlüğü
- Üretim yayını:
  - `localhost` yerine domain/IP (hosting) + env yönetimi

- Günlük fiyat sync’in gerçekten otomatik çalıştığını doğrulama:
  - GitHub Actions açık mı?
  - Secrets var mı: `VEHICLE_PRICE_SYNC_URL`, `VEHICLE_PRICE_SYNC_KEY`
  - Deploy env’de `VEHICLE_PRICE_SYNC_KEY` aynı mı?
- Teklif çıktı:
  - PDF export / yazdırma görünümü (tasarım finalleştikten sonra)
- Liste geliştirmeleri:
  - Tekliflerde filtre/arama/sıralama

## Mevcut Durum Notu
- Şu an DB’ye yazan akış: `/api/offers/[id]/dealer-prices` (bayi fiyatlarını kaydediyor + teklif hesap alanlarını güncelliyor).
- Müşteri/Araç/Teklif oluşturma ve Araç fiyatı aktarma (insert) akışları henüz eklenmedi; bu yüzden P0 listesine alındı.

## Askıya Alınan / Yarım Kalanlar ⚠️
- Araç görselleri (image_url) için eski otomatik scraping/backfill (`/api/vehicles/repair/images`) kapalı.
  - Model sayfasının og:image'ını alıp adları bulanık eşleştirdiği için yanlış görseller getiriyordu.
- 2026-12-22: model fotoğrafları yeniden otomatik (kullanıcı onayıyla), ama farklı yöntemle:
  - Fotoğraf marka + model başına: `public/vehicle-images` (paketle gelen) ve `data/vehicle-images` (indirilen/yüklenen).
    Sayfalar `/api/vehicle-images/photo?brand=&model=` adresinden alır; yeni dosya için build gerekmez.
  - Günlük senkron sonrası `/api/vehicle-images/fill`: eksik modelin fotoğrafı sifiraracal.com marka sayfasındaki
    kendi kartından alınır. Yalnızca birebir ad eşleşmesi; var olan fotoğrafın üzerine yazmaz.
  - Sitede fotoğrafı olmayanlar için araç kartında "Fotoğraf yükle" (`/api/vehicle-images/upload`).
- 2026-12-23: boş motor hacmi ve motor gücü her gün dolduruluyor (`/api/vehicles/fill-specs`, günlük senkrondan sonra):
  - Önce paket adından; sonra sifiraracal.com model sayfasındaki paket kartından (fiyat listesinde hacim yok).
  - Model sayfası elektriklilerde 0 cc/0 hp, hibritlerde yalnızca benzinli motorun gücünü veriyor; bunlar alınmıyor.
  - Model sayfasının hacmi, aynı marka/yakıt/motor tipi/güçteki kayıtlarımızın çoğunluğuyla çelişirse yazılmıyor,
    günlük kayda "NOT WRITTEN" diye düşüyor. Dolu alana hiç yazılmıyor.
  - İlk çalıştırma: hacmi eksik 253→59, gücü eksik 287→113, ÖTV belirsiz 230→94 (değişiklik listesi `tmp/`).

## Önerilen Sıralama
1) Müşteri CRUD + Araç CRUD
2) Teklif oluşturma
3) Araç fiyatı giriş/import (kaynak/format netleşince)

## Notlar
- OneDrive senkronu bazı makinelerde `.next` dosyalarında kilitlenme (EPERM) yapabiliyor; stabilite için proje klasörünü OneDrive dışına taşımak faydalı olabilir.
