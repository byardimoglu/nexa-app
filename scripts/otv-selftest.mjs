// ÖTV hesap motoru için kendi kendini doğrulama testi.
// Çalıştırma: npm run otv:test   (Node 22.18+; .ts dosyalarını doğrudan çalıştırır)
//
// Karar 10115'teki her dilim sınırını, (II) sayılı listenin ticari satırlarını ve bilinen araç
// örneklerini sınar. Kural dosyası
// (db/otv_rules.json) değiştirildiğinde bu test de güncellenmelidir.

import assert from "node:assert/strict";
import rules from "../db/otv_rules.json" with { type: "json" };
import { calculateFromTotalPrice } from "../lib/otv/calc.ts";
import { detectOtvVehicle } from "../lib/otv/detect.ts";

const KDV = 1.2;
let passed = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (err) {
    failures.push(`${name}\n    ${err.message.split("\n").join("\n    ")}`);
  }
}

const total = (matrah, rate) => matrah * (1 + rate) * KDV;
const pct = (r) => Math.round(r * 100);

function calc(vehicle) {
  return calculateFromTotalPrice(vehicle, rules);
}

// 1) Karar'daki her dilim: sınırın tam altı (sınır dahil) ve tam üstü.
const boundaryCases = [
  { name: "≤1400 cc", v: { engineType: "ICE", engineCc: 1332 }, b: [[650000, 0.7], [900000, 0.75], [1100000, 0.8], [null, 0.9]] },
  { name: "1401–1600 cc", v: { engineType: "ICE", engineCc: 1498 }, b: [[850000, 0.75], [1100000, 0.8], [1650000, 0.9], [null, 1.0]] },
  { name: "1601–2000 cc diğer", v: { engineType: "ICE", engineCc: 1968 }, b: [[1650000, 1.5], [null, 1.7]] },
  { name: "1601–1800 cc tam hibrit", v: { engineType: "HYBRID", engineCc: 1798 }, b: [[1250000, 0.7], [null, 0.8]] },
  { name: "2001–2500 cc hibrit >100 kW", v: { engineType: "HYBRID", engineCc: 2487, electricPower: 134 }, b: [[1650000, 1.5], [null, 1.7]] },
  { name: ">2000 cc diğer", v: { engineType: "ICE", engineCc: 2993 }, b: [[null, 2.2]] },
  { name: "Plug-in ≤1600 cc", v: { engineType: "PLUG_IN", engineCc: 1498 }, b: [[1350000, 0.45], [null, 0.75]] },
  { name: "Elektrik ≤160 kW", v: { engineType: "EV", engineCc: null, electricPower: 160 }, b: [[1650000, 0.25], [null, 0.55]] },
  { name: "Elektrik >160 kW", v: { engineType: "EV", engineCc: null, electricPower: 161 }, b: [[1650000, 0.65], [null, 0.75]] },
];

for (const { name, v, b } of boundaryCases) {
  for (let i = 0; i < b.length; i += 1) {
    const [upTo, rate] = b[i];
    const lower = i === 0 ? 0 : b[i - 1][0];
    const probes = [];
    if (upTo != null) probes.push(["sınırda", upTo]);
    if (lower > 0) probes.push(["tabanın 1 TL üstü", lower + 1]);
    if (upTo == null && lower === 0) probes.push(["tek dilim", 2_000_000]);
    for (const [label, matrah] of probes) {
      check(`${name}: matrah ${matrah} (${label}) → %${pct(rate)}`, () => {
        const r = calc({ electricPower: null, vehicleClass: "PASSENGER", ...v, totalPrice: total(matrah, rate) });
        assert.equal(r.status, "OK", r.unknownReason ?? "");
        assert.equal(r.detectedOtvRate, rate);
        assert.ok(Math.abs(r.calculatedMatrah - matrah) < 0.01, `matrah ${r.calculatedMatrah}`);
        assert.equal(r.inGap, false);
      });
    }
  }
}

// 2) Plug-in 1601–1800: 1.350.000'e kadar %85; aşınca genel kurala (hibrit 1601–1800) düşer.
check("Plug-in 1601–1800 cc, matrah 1.350.000 → %85", () => {
  const r = calc({ engineType: "PLUG_IN", engineCc: 1798, electricPower: null, totalPrice: total(1350000, 0.85) });
  assert.equal(r.detectedOtvRate, 0.85);
  assert.equal(r.groupId, "phev-1800");
});
check("Plug-in 1601–1800 cc, matrah 1.400.000 → genel kurala düşer (%80)", () => {
  const r = calc({ engineType: "PLUG_IN", engineCc: 1798, electricPower: null, totalPrice: total(1400000, 0.8) });
  assert.equal(r.groupId, "hybrid-1800");
  assert.equal(r.detectedOtvRate, 0.8);
});

// 3) İki dilim arasındaki boşluk: alt dilimin tavanında kabul edilir.
check("≤1400 cc, 2.400.000 TL boşlukta → %80 tavanda, 24.000 TL fazla", () => {
  const r = calc({ engineType: "ICE", engineCc: 1332, electricPower: null, totalPrice: 2_400_000 });
  assert.equal(r.detectedOtvRate, 0.8);
  assert.equal(r.inGap, true);
  assert.equal(Math.round(r.extraOverCap), 24_000);
  assert.equal(r.differenceToNextTotal, 0);
  assert.equal(r.riskStatus, "UPPER_RISK");
});

// 4) Bilinmeyen girdi: tahmin yok.
check("Motor hacmi yok → belirsiz", () => {
  const r = calc({ engineType: "ICE", engineCc: null, electricPower: null, totalPrice: 2_000_000 });
  assert.equal(r.status, "UNKNOWN");
  assert.equal(r.detectedOtvRate, null);
});
check("Elektrikli, güç yok → belirsiz", () => {
  const r = calc({ engineType: "EV", engineCc: null, electricPower: null, totalPrice: 2_000_000 });
  assert.equal(r.status, "UNKNOWN");
});
check("2001–2500 cc hibrit, elektrik gücü yok → belirsiz", () => {
  const r = calc({ engineType: "HYBRID", engineCc: 2487, electricPower: null, totalPrice: 5_000_000 });
  assert.equal(r.status, "UNKNOWN");
});

// 4b) İndirimle alt dilim: bayi indirimi matrahtan düşer, müşteri ÖTV farkını da kazanır.
const fordPumaGenE = { engineType: "EV", engineCc: null, electricPower: 123, totalPrice: 3_088_800 };
check("Elektrikli 123 kW, 3.088.800 → matrahta 10.645 TL (%0,6) indirimle %25, müşteri 613.800 TL kazanır", () => {
  const r = calc(fordPumaGenE);
  assert.equal(r.detectedOtvRate, 0.55);
  assert.equal(r.previousBracketLimit, 1_650_000);
  assert.equal(r.previousOtvRate, 0.25);
  assert.equal(Math.round(r.differenceToPreviousBracket), 10_645);
  assert.ok(Math.abs(r.discountToPreviousPct - 0.00641) < 0.0001, `oran ${r.discountToPreviousPct}`);
  assert.equal(r.totalAtPrevious, 2_475_000);
  assert.equal(r.differenceToPreviousTotal, 613_800);
  assert.equal(r.lowerPotential, true);
  assert.equal(r.upperRisk, false);
  assert.equal(r.riskStatus, "LOWER_POTENTIAL");
});
check("Bayi indirim payı %0,5 ise aynı araç işaretlenmez", () => {
  const r = calculateFromTotalPrice(fordPumaGenE, rules, { discountPct: 0.005 });
  assert.equal(r.lowerPotential, false);
  assert.equal(r.riskStatus, "SAFE");
});
check("Zam senaryosu: %1,15 zamla üst dilim; %0,5 senaryoda işaretlenmez, %5'te işaretlenir", () => {
  const v = { engineType: "ICE", engineCc: 1332, electricPower: null, totalPrice: 2_349_000 };
  const low = calculateFromTotalPrice(v, rules, { increasePct: 0.005 });
  const def = calculateFromTotalPrice(v, rules);
  assert.ok(Math.abs(low.increaseToNextPct - 0.01149) < 0.0001, `oran ${low.increaseToNextPct}`);
  assert.equal(low.upperRisk, false);
  assert.equal(def.upperRisk, true);
});

// 4c) Gruplar arası sınırlar: 1601–1800 cc plug-in, elektrik motoru 50 kW'ı geçmiyorsa
// 1.350.000 TL'yi aşınca hibrit kuralına değil 1601–2000 cc genel kuralına (%150) düşer.
check("Plug-in 1798 cc, 40 kW, matrah 1.300.000 (%85) → üst sınır 1.350.000'de %150", () => {
  const r = calc({ engineType: "PLUG_IN", engineCc: 1798, electricPower: 40, totalPrice: total(1_300_000, 0.85) });
  assert.equal(r.groupId, "phev-1800");
  assert.equal(r.nextBracketLimit, 1_350_000);
  assert.equal(r.nextOtvRate, 1.5);
  assert.equal(Math.round(r.differenceToNextBracket), 50_000);
});
check("Plug-in 1798 cc, 40 kW, matrah 1.400.000 (%150) → 50.000 TL indirimle %85", () => {
  const r = calc({ engineType: "PLUG_IN", engineCc: 1798, electricPower: 40, totalPrice: total(1_400_000, 1.5) });
  assert.equal(r.groupId, "ice-2000");
  assert.equal(r.previousBracketLimit, 1_350_000);
  assert.equal(r.previousOtvRate, 0.85);
  assert.equal(Math.round(r.differenceToPreviousBracket), 50_000);
  assert.equal(r.totalAtPrevious, 2_997_000);
});
check("Plug-in 1798 cc, kW bilinmiyor, matrah 1.300.000 → sınırın üstü %80 (düşük): üst dilim riski yok", () => {
  const r = calc({ engineType: "PLUG_IN", engineCc: 1798, electricPower: null, totalPrice: total(1_300_000, 0.85) });
  assert.equal(r.detectedOtvRate, 0.85);
  assert.equal(r.nextBracketLimit, null);
  assert.equal(r.upperRisk, false);
});

// 4d) Ticari sınıflar: (II) sayılı listenin sabit oranlı satırları.
for (const [kw, rate] of [[85, 0.1], [86, 0.52], [120, 0.52], [121, 0.75]]) {
  check(`Elektrikli camlı van ${kw} kW → %${pct(rate)}`, () => {
    const r = calc({ engineType: "EV", vehicleClass: "CREW_VAN", engineCc: null, electricPower: kw, totalPrice: 3_000_000 });
    assert.equal(r.detectedOtvRate, rate);
  });
}
check("Elektrikli camlı van, kW yok → belirsiz", () => {
  const r = calc({ engineType: "EV", vehicleClass: "CREW_VAN", engineCc: null, electricPower: null, totalPrice: 3_000_000 });
  assert.equal(r.status, "UNKNOWN");
});
for (const [cc, rate] of [[2993, 0.1], [3000, 0.1], [3001, 0.52], [4000, 0.52], [4001, 0.75]]) {
  check(`Camlı van ${cc} cm³ → %${pct(rate)}`, () => {
    const r = calc({ engineType: "ICE", vehicleClass: "CREW_VAN", engineCc: cc, electricPower: null, totalPrice: 3_000_000 });
    assert.equal(r.detectedOtvRate, rate);
  });
}
check("Ticari sabit oranlı sınıfta dilim komşusu yok", () => {
  const r = calc({ engineType: "ICE", vehicleClass: "MULTIPURPOSE", engineCc: 1499, electricPower: null, totalPrice: 2_000_000 });
  assert.equal(r.nextBracketLimit, null);
  assert.equal(r.previousBracketLimit, null);
});

// 5) Gerçek araç kayıtları: tespit + hesap birlikte.
const vehicles = [
  {
    name: "Renault Megane Sedan ICON 1.3 TCe EDC (2.349.000)",
    f: { brand: "RENAULT", model: "Megane Sedan", packageName: "ICON 1.3 TCe EDC 140 bg", fuelType: "Benzin", engineVolume: "1.3", enginePower: "140 HP" },
    price: 2_349_000,
    expect: (r) => {
      assert.equal(r.detectedOtvRate, 0.8);
      assert.equal(Math.round(r.differenceToNextTotal), 27_000);
      assert.equal(Math.round(r.jumpOnCross), 132_000);
      assert.equal(r.riskStatus, "UPPER_RISK");
    },
  },
  {
    name: "Toyota Corolla Dream 1.5 Multidrive S (2.762.000) → %90",
    f: { brand: "TOYOTA", model: "Corolla", packageName: "Dream 1.5 Multidrive S", fuelType: "Benzin", engineVolume: "1.5" },
    price: 2_762_000,
    expect: (r) => assert.equal(r.detectedOtvRate, 0.9),
  },
  {
    name: "VW T-Roc Yeni Life 1.5 eTSI (hafif hibrit, 2.916.100) → 1401–1600 cc, %90",
    f: { brand: "VOLKSWAGEN", model: "T-Roc", packageName: "Yeni Life 1.5 eTSI ACT 150 PS DSG", fuelType: "Benzin", engineVolume: "1.5" },
    price: 2_916_100,
    expect: (r) => {
      assert.equal(r.groupId, "ice-1600");
      assert.equal(r.detectedOtvRate, 0.9);
    },
  },
  {
    name: "Toyota Corolla Hybrid Dream 1.8 e-CVT (2.976.000) → %80, varsayımlı",
    f: { brand: "TOYOTA", model: "Corolla", packageName: "Hybrid Dream 1.8 e-CVT", fuelType: "Benzin", engineVolume: "1.8", enginePower: "98 HP" },
    price: 2_976_000,
    expect: (r) => {
      assert.equal(r.groupId, "hybrid-1800");
      assert.equal(r.detectedOtvRate, 0.8);
      assert.ok(r.assumptions.length > 0);
    },
  },
  {
    name: "Honda CR-V e:HEV 2.0 → 1601–2000 diğer (silindir 1800'ü geçiyor)",
    f: { brand: "HONDA", model: "CR-V e:HEV", packageName: "Advance 2.0 L Hibrit", fuelType: "Benzin", engineVolume: "2.0" },
    price: 6_000_000,
    expect: (r) => assert.equal(r.groupId, "ice-2000"),
  },
  {
    name: "Volvo XC90 T8 Plug-in 2.0 → 1601–2000 diğer",
    f: { brand: "VOLVO", model: "XC90", packageName: "Plus Bright T8 AWD Plug-in Hybrid", fuelType: "Benzin", engineVolume: "2.0" },
    price: 9_000_000,
    expect: (r) => {
      assert.equal(r.groupId, "ice-2000");
      assert.equal(r.detectedOtvRate, 1.7);
    },
  },
  {
    name: "Elektrikli, 150 kW (1.900.000) → %25",
    f: { brand: "VOLVO", model: "EX40", packageName: "Plus", fuelType: "Elektrik", enginePower: "150 kW" },
    price: 1_900_000,
    expect: (r) => assert.equal(r.detectedOtvRate, 0.25),
  },
  {
    name: "Elektrikli, 218 PS (160 kW) → ≤160 kW kuralı",
    f: { brand: "TOGG", model: "T10X", packageName: "V1 RWD Standart Menzil", fuelType: "Elektrik", enginePower: "218 HP" },
    price: 2_000_000,
    expect: (r) => assert.equal(r.groupId, "ev-160"),
  },
  {
    name: "Elektrikli, \"220 HP\" (160 kW yuvarlaması) → ≤160 kW, varsayım yazılır",
    f: { brand: "RENAULT", model: "Megane E-Tech", packageName: "Esprit Alpine EV60 220 HP", fuelType: "Elektrik", enginePower: "220 HP" },
    price: 2_486_000,
    expect: (r) => {
      assert.equal(r.groupId, "ev-160");
      // 2.486.000, %25 tavanını (2.475.000) 11.000 aşıyor, %55 tabanının (3.069.000) altında: sınırda.
      assert.equal(r.detectedOtvRate, 0.25);
      assert.equal(r.inGap, true);
      assert.ok(r.assumptions.some((a) => a.includes("220 HP")));
    },
  },
  {
    name: "Elektrikli, 229 HP (168 kW) → 160 kW üstü",
    f: { brand: "HYUNDAI", model: "IONIQ 5", packageName: "Progressive 229 PS", fuelType: "Elektrik", enginePower: "229 HP" },
    price: 3_000_000,
    expect: (r) => assert.equal(r.groupId, "ev-160-plus"),
  },
  {
    name: "Tutarlar kuruşa yuvarlanır (3.267.000 − 2.386.000 = 881.000)",
    f: { brand: "RENAULT", model: "Megane E-Tech", packageName: "Techno EV60", fuelType: "Elektrik", enginePower: "165 kW" },
    price: 2_386_000,
    expect: (r) => assert.equal(r.differenceToNextTotal, 881_000),
  },
  {
    name: "Jeep Avenger 4xe → 48V hafif hibrit, plug-in değil",
    f: { brand: "JEEP", model: "Avenger 4XE", packageName: "Overland 1.2 145hp + Sunroof", fuelType: "Benzin", engineVolume: "1.2" },
    price: 3_000_000,
    expect: (r) => assert.equal(r.groupId, "ice-1400"),
  },
  {
    name: "Jeep Compass e-Hybrid 1.5 → 48V hafif hibrit",
    f: { brand: "JEEP", model: "Compass", packageName: "S Limited e-Hybrid 1.5 130hp", fuelType: "Benzin", engineVolume: "1.5" },
    price: 3_500_000,
    expect: (r) => assert.equal(r.groupId, "ice-1600"),
  },
  {
    name: "VW Passat 1.5 eHybrid → plug-in",
    f: { brand: "VOLKSWAGEN", model: "Yeni Passat", packageName: "Elegance 1.5 eHybrid 204 PS DSG", fuelType: "Benzin", engineVolume: "1.5" },
    price: 3_500_000,
    expect: (r) => assert.equal(r.groupId, "phev-1600"),
  },
  {
    name: "Renault Kangoo Van → panel van",
    f: { brand: "RENAULT", model: "Kangoo Van", packageName: "L2 Equilibre 1.5 Blue dCi EDC 115 bg", fuelType: "Dizel", engineVolume: "1.5" },
    price: 1_700_000,
    expect: (r) => {
      assert.equal(r.groupId, "panel-van");
      assert.equal(r.detectedOtvRate, 0.04);
      assert.ok(r.assumptions.some((a) => a.includes("620 kg")), "istiap haddi varsayımı yazılmalı");
    },
  },
  {
    name: "Toyota Proace Max L4H2 15m³ → panel van (adında 'van' yok)",
    f: { brand: "TOYOTA", model: "Proace Max", packageName: "L4H2 15m³ 2.2 D 140 HP M/T 4.25T", fuelType: "Dizel", engineVolume: "2.2" },
    price: 2_121_000,
    expect: (r) => assert.equal(r.groupId, "panel-van"),
  },
  {
    name: "Ford Transit Courier 2.9m3 → panel van",
    f: { brand: "FORD", model: "Transit Courier", packageName: "Trend 1.5L EcoBlue 100PS 2.9m3 6 İleri Manuel", fuelType: "Dizel", engineVolume: "1.5" },
    price: 1_300_000,
    expect: (r) => assert.equal(r.groupId, "panel-van"),
  },
  {
    name: "Citroen Jumper 15M³ Okul, koltuk sayısı yok → belirsiz (minibüs %9 mu midibüs %4 mü)",
    f: { brand: "CITROEN", model: "Jumper", packageName: "4.2T (15M³) Okul 2.2 BlueHDi 140 HP - 6 İleri Manuel", fuelType: "Dizel", engineVolume: "2.2" },
    price: 2_500_000,
    expect: (r) => {
      assert.equal(r.status, "UNKNOWN");
      assert.match(r.unknownReason, /Koltuk sayısı/);
    },
  },
  {
    name: "Peugeot Boxer Minib&#252;s (16+1) → HTML kodu çözülür, sürücü dahil 17 kişi: midibüs %4",
    f: { brand: "PEUGEOT", model: "Boxer Minib&#252;s", packageName: "Personel (16+1) 2.2 BlueHDi 140hp MT6 S&S", fuelType: "Dizel", engineVolume: "2.2" },
    price: 2_500_000,
    expect: (r) => {
      assert.equal(r.groupId, "midibus");
      assert.equal(r.detectedOtvRate, 0.04);
    },
  },
  {
    name: "Mercedes eSprinter Panelvan, Okul 14+1 → sürücü dahil 15 kişi: minibüs %9 (adında panelvan geçse de)",
    f: { brand: "MERCEDES", model: "eSprinter Panelvan", packageName: "Okul 14+1", fuelType: "Elektrik", enginePower: null },
    price: 4_000_000,
    expect: (r) => {
      assert.equal(r.groupId, "minibus");
      assert.equal(r.detectedOtvRate, 0.09);
    },
  },
  {
    name: "Ford Transit Van, Camlı Van 1+1 → 87.04 yan pencereli, ≤3000 cm³: %10",
    f: { brand: "FORD", model: "Yeni Transit Van", packageName: "Deluxe Camlı Van (Jumbo Şasi, 1+1), 440E, Camlı Van, 2.0L EcoBlue Upgrade 165PS", fuelType: "Dizel", engineVolume: "2.0" },
    price: 2_800_000,
    expect: (r) => {
      assert.equal(r.groupId, "crew-van-3000");
      assert.equal(r.detectedOtvRate, 0.1);
    },
  },
  {
    name: "VW Caravelle (8+1) → 87.03 sürücü dahil 9 kişilik, ≤3200 cm³: %15",
    f: { brand: "VOLKSWAGEN", model: "Caravelle", packageName: "Life 2.0 TDI (8+1) Uzun Şasi 150 PS Otomatik", fuelType: "Dizel", engineVolume: "2.0" },
    price: 3_055_000,
    expect: (r) => {
      assert.equal(r.groupId, "nine-seater");
      assert.equal(r.detectedOtvRate, 0.15);
    },
  },
  {
    name: "Peugeot E-3008 157 kW, motor gücü alanında \"210 kW\" (beygir) → paket adı esas, ≤160 kW",
    f: { brand: "PEUGEOT", model: "E-3008", packageName: "Allure 157kW (210hp)", fuelType: "Elektrik", enginePower: "210 kW" },
    price: 3_486_500,
    expect: (r) => {
      assert.equal(r.groupId, "ev-160");
      assert.ok(r.assumptions.some((a) => a.includes("paket adı esas")));
    },
  },
  {
    name: "Paket adında şarj gücü de var → en büyük kW motor gücüdür",
    f: { brand: "X", model: "EV", packageName: "Long Range 150 kW, 11 kW AC şarj, 77 kWh", fuelType: "Elektrik", enginePower: null },
    price: 2_000_000,
    expect: (r) => assert.equal(r.groupId, "ev-160"),
  },
  {
    name: "Cupra Leon VZ 1.5 eTSI, yakıt yanlışlıkla \"Elektrik\" → içten yanmalı 1401–1600 cc",
    f: { brand: "CUPRA", model: "Leon", packageName: "VZ 1.5 eTSI (mHEV) 150 PS DSG VZ Line", fuelType: "Elektrik", engineVolume: null, enginePower: null },
    price: 3_079_000,
    expect: (r) => {
      assert.equal(r.groupId, "ice-1600");
      assert.equal(r.detectedOtvRate, 0.9);
      assert.ok(r.assumptions.some((a) => a.includes("Yakıt türü Elektrik")));
    },
  },
  {
    name: "Skoda Octavia Combi → binek (Combi station wagon'dur)",
    f: { brand: "SKODA", model: "Octavia", packageName: "Combi Sportline 1.5 TSI mHEV 150 PS DSG", fuelType: "Benzin", engineVolume: "1.5" },
    price: 3_560_900,
    expect: (r) => assert.equal(r.groupId, "ice-1600"),
  },
  {
    name: "Renault Kangoo Multix → kombi (87.03 çok amaçlı) %15",
    f: { brand: "RENAULT", model: "Kangoo Multix", packageName: "Equilibre 1.5 Blue dCi", fuelType: "Dizel", engineVolume: "1.5" },
    price: 1_600_000,
    expect: (r) => {
      assert.equal(r.groupId, "multipurpose-2000");
      assert.equal(r.detectedOtvRate, 0.15);
    },
  },
  {
    name: "Toyota Proace City Passion X-Pack 1.5 D (2.485.500) → kombi %15, matrah 1.801.087 (binek %80 değil)",
    f: { brand: "TOYOTA", model: "Proace City", packageName: "Passion X-Pack 1.5 D 130 HP A/T", fuelType: "Dizel", engineVolume: "1.5", enginePower: "130 HP" },
    price: 2_485_500,
    expect: (r) => {
      assert.equal(r.groupId, "multipurpose-2000");
      assert.equal(r.detectedOtvRate, 0.15);
      assert.ok(Math.abs(r.calculatedMatrah - 2_485_500 / 1.15 / 1.2) < 0.01, `matrah ${r.calculatedMatrah}`);
      assert.ok(r.assumptions.some((a) => a.includes("Kombi gövdeli")));
    },
  },
  {
    name: "Toyota Proace City Cargo → panel van %4",
    f: { brand: "TOYOTA", model: "Proace City Cargo", packageName: "Vision 1.5 D 100 HP 6 M/T", fuelType: "Dizel", engineVolume: "1.5" },
    price: 1_518_000,
    expect: (r) => assert.equal(r.groupId, "panel-van"),
  },
  {
    name: "Toyota Proace Verso, koltuk düzeni yazmıyor → 9 kişilik varsayımı, %15",
    f: { brand: "TOYOTA", model: "Proace Verso", packageName: "Passion 2.0 D 180 HP A/T", fuelType: "Dizel", engineVolume: "2.0" },
    price: 2_211_000,
    expect: (r) => {
      assert.equal(r.groupId, "nine-seater");
      assert.ok(r.assumptions.some((a) => a.includes("8+1")));
    },
  },
  {
    name: "9 kişilik ama 3200 cm³ üstü → binek oranı",
    f: { brand: "X", model: "Van", packageName: "Lounge 8+1 3.5 V6", fuelType: "Benzin", engineVolume: "3.5" },
    price: 9_000_000,
    expect: (r) => assert.equal(r.groupId, "ice-2000-plus"),
  },
  {
    name: "VW Multivan (6+1) → binek (7 kişilik)",
    f: { brand: "VOLKSWAGEN", model: "Multivan", packageName: "Style 1.5 TSI eHybrid (6+1) Uzun Şasi 245 PS DSG 4Motion", fuelType: "Benzin", engineVolume: "1.5" },
    price: 8_012_000,
    expect: (r) => assert.equal(r.groupId, "phev-1600"),
  },
  {
    name: "Subaru Forester e-BOXER → binek (Peugeot Boxer sanılmaz)",
    f: { brand: "SUBARU", model: "Forester", packageName: "Fun 2.0i e-BOXER", fuelType: "Benzin", engineVolume: "2.0" },
    price: 4_719_900,
    expect: (r) => assert.equal(r.groupId, "ice-2000"),
  },
  {
    name: "Binek paket adında \"servis\" geçmesi minibüs yapmaz",
    f: { brand: "RENAULT", model: "Clio", packageName: "Techno 1.0 TCe 90 bg 3 yıl servis bakım", fuelType: "Benzin", engineVolume: "1.0" },
    price: 1_500_000,
    expect: (r) => assert.equal(r.groupId, "ice-1400"),
  },
  {
    name: "Ford Transit Minibüs 14+1 → minibüs %9; 16+1 → midibüs %4",
    f: { brand: "FORD", model: "Yeni Transit Minibüs", packageName: "Deluxe Minibüs (Uzun Şasi, 14+1), 410L, 14+1, 2.0L EcoBlue 165PS", fuelType: "Dizel", engineVolume: "2.0" },
    price: 2_880_900,
    expect: (r) => {
      assert.equal(r.groupId, "minibus");
      const r16 = calc({ ...detectOtvVehicle({ brand: "FORD", model: "Yeni Transit Minibüs", packageName: "Deluxe Minibüs (Jumbo Şasi, 16+1), 440E, 16+1, 2.0L", fuelType: "Dizel", engineVolume: "2.0" }), totalPrice: 3_000_000 });
      assert.equal(r16.groupId, "midibus");
    },
  },
  {
    name: "Sürücü dahil 26 kişi → otobüs %1",
    f: { brand: "MERCEDES", model: "Sprinter Okul", packageName: "Okul 25+1", fuelType: "Dizel", engineVolume: "2.1" },
    price: 6_000_000,
    expect: (r) => assert.equal(r.groupId, "bus"),
  },
  {
    name: "Ford Transit Van, Çift Kabin Van 5+1 7.2m3 → 87.04 ikinci sıra koltuklu: %10",
    f: { brand: "FORD", model: "Yeni Transit Van", packageName: "Trend Çift Kabin Van (Uzun Şasi), 350L, 5+1, 7.2m3, 2.0L EcoBlue Upgrade 165PS", fuelType: "Dizel", engineVolume: "2.0" },
    price: 2_646_900,
    expect: (r) => assert.equal(r.groupId, "crew-van-3000"),
  },
  {
    name: "Opel Vivaro City Van, hacim alanında 3.8, paket adında 2.0 → paket adı esas, %10 (%52 değil)",
    f: { brand: "OPEL", model: "Vivaro City Van", packageName: "Ultimate XL 2.0 145 HP Dizel MT6", fuelType: "Dizel", engineVolume: "3.8" },
    price: 1_926_000,
    expect: (r) => {
      assert.equal(r.groupId, "crew-van-3000");
      assert.ok(r.assumptions.some((a) => a.includes("paket adı esas")));
    },
  },
  {
    name: "Ford Transit Kamyonet Tek Kabin → %4",
    f: { brand: "FORD", model: "Yeni Transit Kamyonet", packageName: "Trend Tek Kabin (Uzun Şasi, Kasalı), 350L, 2.0L EcoBlue Upgrade 165PS", fuelType: "Dizel", engineVolume: "2.0" },
    price: 2_244_200,
    expect: (r) => {
      assert.equal(r.groupId, "goods-other");
      assert.equal(r.detectedOtvRate, 0.04);
    },
  },
  {
    name: "Toyota Hilux 4x4 → arazi taşıtı (N1G) %50",
    f: { brand: "TOYOTA", model: "Hilux", packageName: "Invincible 2.4 D-4D 4x4 A/T", fuelType: "Dizel", engineVolume: "2.4" },
    price: 4_276_000,
    expect: (r) => {
      assert.equal(r.groupId, "offroad-goods");
      assert.equal(r.detectedOtvRate, 0.5);
    },
  },
  {
    name: "SsangYong Musso Grand 4x2 → %4",
    f: { brand: "SSANGYONG", model: "Musso Grand", packageName: "Platinum Plus 2.2 Dizel 4x2 AT", fuelType: "Dizel", engineVolume: "2.2" },
    price: 1_905_000,
    expect: (r) => assert.equal(r.groupId, "goods-other"),
  },
  {
    name: "Toyota Hilux, çekiş yazmıyor → belirsiz (4x4 %50, 4x2 %4)",
    f: { brand: "TOYOTA", model: "Hilux", packageName: "Adventure 2.8 D-4D Mild Hybrid Power A/T", fuelType: "Dizel", engineVolume: "2.8" },
    price: 3_000_000,
    expect: (r) => {
      assert.equal(r.status, "UNKNOWN");
      assert.match(r.unknownReason, /çekişi/);
    },
  },
  {
    name: "VW ID.4 \"Pure 125 (170) KW (PS)\" → 125 kW",
    f: { brand: "VOLKSWAGEN", model: "ID.4", packageName: "Pure 125 (170) KW (PS)", fuelType: "Elektrik", enginePower: null },
    price: 2_400_000,
    expect: (r) => assert.equal(r.groupId, "ev-160"),
  },
  {
    name: "Citroen Ami \"6 kW\" → tek haneli kW okunur",
    f: { brand: "CITROEN", model: "Ami", packageName: "Yeni Ami 6 kW Elektrik Motor", fuelType: "Elektrik", enginePower: null },
    price: 545_000,
    expect: (r) => assert.equal(r.groupId, "ev-160"),
  },
  {
    name: "Land Rover, paket adında \"2.997 cc\"",
    f: { brand: "LAND ROVER", model: "Range Rover", packageName: "Autobiography Dizel - Mild Hybrid 2.997 cc - 350 bg", fuelType: "Dizel", engineVolume: null },
    price: 20_000_000,
    expect: (r) => assert.equal(r.groupId, "ice-2000-plus"),
  },
];

for (const { name, f, price, expect } of vehicles) {
  check(name, () => {
    const input = detectOtvVehicle(f);
    const r = calc({ ...input, totalPrice: price });
    expect(r);
  });
}

if (failures.length) {
  console.error(`ÖTV testi: ${passed} geçti, ${failures.length} başarısız\n`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log(`ÖTV testi: ${passed} kontrolün hepsi geçti (Karar ${rules.source.decreeNo}).`);
