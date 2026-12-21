# ÖTV kuralları

Uygulama, binek otomobillerin ÖTV oranını liste fiyatından (KDV ve ÖTV dahil toplam) geriye doğru hesaplar.

- Kurallar: `db/otv_rules.json` (grup tabanlı, `schemaVersion: 2`)
- Hesap motoru: `lib/otv/calc.ts`
- Araç bilgisinden motor tipi, silindir hacmi, elektrik motoru gücü ve araç sınıfını çıkaran kod: `lib/otv/detect.ts`
- Test: `npm run otv:test`
- Resmî metin: `public/otv/20250724-5.pdf` (10115 sayılı Cumhurbaşkanı Kararı, RG 24.07.2025, sayı 32965)

Uygulama PDF'i çalışırken okumaz. PDF yalnızca insanlar için referanstır.

## Kural dosyasının yapısı

```jsonc
{
  "schemaVersion": 2,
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
| `vehicleClass` | `PASSENGER`, `COMMERCIAL_PASSENGER` (camlı ticari, combi, city van), `COMMERCIAL_PANEL_VAN`, `COMMERCIAL_OTHER` |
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

## Kapsam dışı

Ticari araç kuralları (`commercial-passenger`, `commercial-panel-van`) 10115 sayılı Karar'ın kapsamında değildir. Önceki kural setinden aynen aktarılmıştır ve resmî kaynakla doğrulanmamıştır. Pick-up ve ağır ticari araçlar (`COMMERCIAL_OTHER`) için kural tanımlı değildir; bu araçlarda sonuç "belirsiz" görünür.
