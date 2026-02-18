# NEXA – MASTER DOCUMENT
Version: v1.0
Status: LOCKED (Core Logic & Offer Format)

---

## 1. PROJE TANIMI

Nexa; araç alım süreçlerinde müşterilere en uygun fiyatı bulmak, teklifleri karşılaştırmak, danışmanlık bedelini şeffaf şekilde hesaplamak ve süreci uçtan uca yönetmek için geliştirilmiş web tabanlı bir uygulamadır.

İlk aşamada tek kullanıcı (admin) tarafından kullanılacaktır.
Mimari, ileride çoklu kullanıcıya geçişi destekleyecek şekilde tasarlanmıştır.

---

## 2. TEMEL PRENSİPLER

- Database arka plandaki tek doğru kaynaktır
- Tüm veri girişleri web uygulaması üzerinden yapılır
- DB’ye manuel veri girişi sadece test amaçlıdır
- Teklif PDF formatı kilitlidir
- Müşteri gerçek bayi isimlerini ASLA görmez
- Bayiler müşteriye “Bayi 1, Bayi 2 …” olarak gösterilir
- Teklif onaylandığında snapshot alınır ve veri kilitlenir

---

## 3. KULLANICI ROLÜ

### Admin
- Müşteri ekler ve yönetir
- Araçları görüntüler
- Teklif oluşturur
- Teklif onaylar
- Raporları görüntüler

---

## 4. VERİTABANI (SUPABASE)

### Tablolar
- users
- customers
- vehicles
- vehicle_prices
- dealers
- offers
- offer_dealer_prices
- revenue

Tüm tablolar Supabase PostgreSQL üzerinde oluşturulmuştur.

---

## 5. TEKLİF AKIŞI (UÇTAN UCA)

1. Müşteri oluşturulur
2. Araç seçilir
3. Teklif oluşturulur (status=draft)
4. Bayi fiyatları girilir
5. Sistem otomatik hesaplar:
   - En düşük bayi fiyatı
   - En yüksek bayi fiyatı
   - Araç başı avantaj
   - Toplam avantaj
   - Danışmanlık ücreti
   - Net avantaj
6. Teklif PDF olarak üretilir
7. Teklif müşteriye gönderilir (status=sent)
8. Müşteri onaylarsa:
   - status=approved
   - revenue kaydı oluşur

---

## 6. DANIŞMANLIK HESAPLAMA KURALLARI

### Müşteri fiyat getirmişse
- Referans fiyat = müşteri fiyatı
- Danışmanlık = (referans - en düşük bayi) x %20

### Müşteri fiyat getirmemişse
- Referans fiyat = en yüksek bayi fiyatı
- Danışmanlık = (en yüksek - en düşük bayi) x %20

### Toplamlar
- Toplam avantaj = araç başı avantaj x adet
- Toplam danışmanlık = araç başı danışmanlık x adet
- Net avantaj = toplam avantaj - toplam danışmanlık

---

## 7. KİLİTLİ TEKLİF PDF FORMAT

### Üst Bilgi
- Teklif No (YYYYMMDDXXXX)
- Tarih

### Müşteri Bilgileri
- Ünvan / Ad Soyad
- Vergi No / TCKN
- Vergi Dairesi

### Araç Bilgileri
- Marka
- Model (donanım dahil)
- Adet

### Teklif Tablosu (Müşteri Görünümü)
- Bayi 1, Bayi 2 …
- Anahtar teslim fiyatlar

### Değerlendirme Özeti
- Araç başı avantaj
- Toplam avantaj
- Danışmanlık ücreti
- Net avantaj (vurgulu)

### Sabit Metin
- Danışmanlık açıklaması
- Hukuki bilgilendirme

---

## 8. PDF DOSYA ADI STANDARDI

{MUSTERI_UNVAN}_{MARKA}_{TEKLIF_NO}.pdf

Türkçe karakterler normalize edilir.
Boşluklar '_' olur.

---

## 9. NAVİGASYON

- Dashboard
- Müşteriler
- Araçlar
- Teklifler
- Bayiler
- Raporlar
- (İleri aşama) Kiralama vs Satın Alma

---

## 10. YAPAY ZEKA İÇİN ANA PROMPT

Bu dosya Nexa uygulamasının tek referans dokümanıdır.
Bu dokümana birebir uyarak:

- Next.js App Router projesi oluştur
- Supabase ile entegre backend kur
- Teklif CRUD yapısını oluştur
- Snapshot mantığını uygula
- Bu teklif formatına birebir uyan HTML üret
- HTML’i PDF’e dönüştür
- Bayi isimlerini müşteri tarafında gizle

Varsayım yapma.
Kuralları değiştirme.

---

## 11. VS CODE BAŞLANGIÇ

1. Klasör oluştur:
   nexa-app
2. VS Code ile aç
3. Terminal:
   npx create-next-app@latest .
4. TypeScript: YES
5. App Router: YES
6. Tailwind: YES
7. Bu dosyayı proje köküne ekle

---

END OF DOCUMENT
