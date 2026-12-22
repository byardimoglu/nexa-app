# ÖTV kuralları

Uygulama, araçların ÖTV oranını liste fiyatından (KDV ve ÖTV dahil toplam) geriye doğru hesaplar: matrah dilimli binek otomobiller (87.03 "Diğerleri") ve tek oranlı satırlar (87.03'ün 8+1 ve kombi satırları, 87.02, 87.04).

- Kurallar: `db/otv_rules.json` (grup tabanlı, `schemaVersion: 3`)
- Hesap motoru: `lib/otv/calc.ts`
- Araç bilgisinden motor tipi, silindir hacmi, elektrik motoru gücü ve araç sınıfını çıkaran kod: `lib/otv/detect.ts`
- Test: `npm run otv:test`
- Resmî metin: `public/otv/20250724-5.pdf` (10115 sayılı Cumhurbaşkanı Kararı, RG 24.07.2025, sayı 32965)

Uygulama PDF'i çalışırken okumaz. PDF yalnızca insanlar için referanstır.

## Kural dosyasının yapısı

```jsonc
{
  "schemaVersion": 3,
  "source": { "decreeNo": "10115", "gazetteDate": "2025-07-24", "gazetteNo": "32965", "pdf": "/otv/20250724-5.pdf", ... },
  "kdvRate": 0.2,
  "groups": [
    {
      "id": "ice-1600",
      "label": "Motor silindir hacmi 1400 cm³'ü geçen fakat 1600 cm³'ü geçmeyenler",
      "vehicleClass": "PASSENGER",
      "engineTypes": ["ICE", "HYBRID", "PLUG_IN"],
      "ccOver": 1400,          // cc > 1400
      "ccMax": 1600,           // cc <= 1600
      "brackets": [
        { "upTo": 850000,  "rate": 0.75 },   // matrah 850.000 TL'yi aşmayanlar
        { "upTo": 1100000, "rate": 0.80 },
        { "upTo": 1650000, "rate": 0.90 },
        { "upTo": null,    "rate": 1.00 }    // diğerleri
      ]
    }
  ]
}
```

Gruplar yukarıdan aşağı sırayla denenir ve aracın uyduğu ilk grup uygulanır. Bu yüzden sıra önemlidir. Özel durumlar (plug-in, sadece elektrikli, elektrik motorlu 1600–2000 cm³ ve 2000–2500 cm³) genel silindir hacmi gruplarından önce gelir.

Alanlar:

| Alan | Anlamı |
| --- | --- |
| `vehicleClass` | (II) sayılı listede aracın girdiği satır; aşağıdaki "Tek oranlı sınıflar" tablosuna bakın |
| `engineTypes` | Grubun uygulandığı motor tipleri: `ICE`, `HYBRID`, `PLUG_IN`, `EV`. Hafif hibritler (mild hybrid, 48V, eTSI) `ICE` sayılır. |
| `ccOver` / `ccMax` | Silindir hacmi `ccOver`'ı geçen ve `ccMax`'ı geçmeyenler (cm³) |
| `electricKwOver` / `electricKwMax` | Elektrik motoru gücü koşulu (kW) |
| `ifElectricKwUnknown` | Güç bilinmiyorsa: `"assume"` koşulu sağlanmış sayar ve `assumptionIfUnknown` metnini sonuca yazar; `"unknown"` (varsayılan) sonucu "belirsiz" yapar |
| `assumption` | Grup her eşleştiğinde sonuca yazılan varsayım (ör. plug-in menzil ve CO₂ koşulları) |
| `unknownReason` | Sonuç belirsiz kaldığında kullanıcıya gösterilen açıklama |
| `brackets` | Artan sırada matrah dilimleri. `upTo` sınırı dahildir ("aşmayanlar"). Son dilimin `upTo` değeri `null` değilse grup kapalıdır: matrah son sınırı aşarsa sıradaki gruba geçilir. |
| `note` | Sayfada grubun altında gösterilen not |

## Hesap

Toplam fiyat = matrah × (1 + ÖTV oranı) × (1 + KDV oranı).

Motor, her dilim için matrahı geriye doğru hesaplar ve matrahın düştüğü ilk dilimi seçer. Bir dilimin tavanındaki toplam fiyat ile sonraki dilimin başladığı toplam fiyat arasında boşluk vardır. Bu aralıktaki fiyatlar alt dilimden, matrah tavanda kabul edilerek hesaplanır ve sonuçta `inGap: true` ile işaretlenir.

Silindir hacmi, sınıf ya da gereken elektrik motoru gücü bilinmiyorsa motor tahmin yapmaz; `status: "UNKNOWN"` ve bir açıklama döner.

## Yeni karar çıktığında

1. Resmî Gazete'deki karar PDF'ini `public/otv/` altına ekleyin ve `source.pdf` alanını güncelleyin.
2. `source` bilgilerini (karar sayısı, tarih, RG sayısı, yürürlük) güncelleyin.
3. Grupları ve dilimleri karar metnine göre düzenleyin. Sınırların dahil olduğunu ("aşmayanlar") ve grup sırasını koruyun.
4. `scripts/otv-selftest.mjs` içindeki beklenen değerleri yeni oranlara göre güncelleyin ve `npm run otv:test` çalıştırın.
5. Uygulamayı yeniden derleyin (`npm run build`) ve sunucuyu yeniden başlatın.

`npm run otv:import` Excel'den eski düz formatı üretir. `db/otv_rules.json` grup tabanlı olduğu için betik bu dosyanın üzerine yazmaz; çıktıyı `db/otv_rules.excel-import.json` dosyasına yalnızca karşılaştırma için yazar.

## Tek oranlı sınıflar (8+1, kombi ve ticari)

Bu satırlar 10115 sayılı Karar'la değişmedi; oranlar 4760 sayılı Kanun'a ekli (II) sayılı listenin kendisinden alındı. Kontrol edilen kaynaklar: TÜRMOB "ÖTV Oran ve Tutarları" tablosu (güncelleme 18.07.2023), ÖTV (II) Sayılı Liste Uygulama Genel Tebliği'nin güncel metni (II/B-2.1–2.4 ve 2.10) ve 4x4 pick-up oranı için 7555 sayılı Kanun (yürürlük 24.07.2025).

| `vehicleClass` | Liste satırı | Oran |
| --- | --- | --- |
| `PASSENGER` | 87.03 "Diğerleri" (binek) | silindir hacmi ve matraha göre dilimli (10115) |
| `MULTIPURPOSE` | 87.03 çok amaçlı taşıt: yük taşımaya göre yapılmış, ≤3,5 t, yolcu kapasitesi istiap haddinin %50'sinin altında; < 2000 cm³ (istiap > 850 kg ise < 2800 cm³) | %15, elektrikli %10 |
| `NINE_SEATER` | 87.03 sürücü dahil 9 kişilik (8+1), ≤ 3200 cm³ | %15, elektrikli %10 |
| `MINIBUS` / `MIDIBUS` / `BUS` | 87.02, sürücü dahil 10–15 / 16–25 / 26+ kişi | %9 / %4 / %1 |
| `CREW_VAN` | 87.04, azami yüklü kütle ≤ 4700 kg, sürücü sırasından başka oturma yeri ya da yan penceresi olan kapalı kasa | ≤3000 cm³ %10, ≤4000 cm³ %52, üstü %75; elektrikli ≤85 kW %10, ≤120 kW %52, üstü %75 |
| `PANEL_VAN` | 87.04 "Diğerleri", camsız kapalı kasa | %4 (istiap haddi 620 kg'ın altındaysa %10) |
| `OFFROAD_GOODS` | 87.04 "Diğerleri", ≤ 3500 kg arazi taşıtı (N1G; 4x4 pick-up) | %50 |
| `GOODS_OTHER` | 87.04 "Diğerleri": kamyonet, açık kasa, 4x2 pick-up, kamyon | %4 |

8+1 ve kombi araçlar binek pozisyonundadır (87.03) ve ruhsatta otomobil olarak geçebilir. ÖTV'leri ise 10115 sayılı Karar'ın matrah dilimlerine değil, listedeki kendi satırlarına göre hesaplanır. 9 kişilik satırı fiziken sürücü dahil 9 oturma yeri olan araçlara uygulanır; 7+1 gibi düzenler ve 3200 cm³'ü geçenler binek dilimlerine girer. ÖTV Genel Tebliği II/B-2.2 bu satırın azami ağırlığa bakmadığını da gösterir: 3,5 tonu aşan taşıtlar "Diğerleri"ne girer, "sürücü dâhil 9 kişilik oturma yeri olup motor silindir hacmi 3200 cm³'ü geçmeyenler" hariç. Liste fiyatları da bunu doğrular: Tourneo Custom 8+1, Trafic Combi 8+1 ve Caravelle 8+1 binek dilimiyle (%150) hesaplansa vergisiz fiyatları aynı kasanın %10'luk kombi van sürümünün yarısına düşer.

Veride ruhsat sınıfı (M1/N1), koltuk düzeni ve istiap haddi yok; sınıf `lib/otv/detect.ts` içinde paket ve model adından çıkarılır ("Combi", "Multix", "8+1", "14+1", "Camlı Van", "Kamyonet", "4x4"…). Binek dışındaki her sınıf sonuçta varsayım olarak yazılır. Çıkarılamayan bilgi tahmin edilmez: çekişi yazmayan pick-up ve koltuk sayısı yazmayan okul/servis aracı "belirsiz" görünür.

## Kapsam dışı

- 87.03 "Diğerleri" için 7590 sayılı Kanun'la getirilen asgari ÖTV tutarı (L sınıfı 30.000 TL, diğerleri 100.000 TL; RG 31.07.2026) modellenmedi. Bu aralıktaki binek otomobillerde oranla bulunan ÖTV zaten bu tutarın üstündedir.
- Çift kabin pick-up'larda yük alanı tabanı dingil mesafesinin %50'sinden kısa olanlar 87.03'e girer (Tebliğ II/B-2.3); bu ayrım veride olmadığı için pick-up'lar 87.04 kabul edilir.
