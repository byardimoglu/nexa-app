export type ExternalPriceSource = {
  id: string;
  brand: string;
  label: string;
  url: string;
  type: "html" | "pdf";
  note?: string;
};

// Allowlist: only these URLs will be fetched server-side.
export const EXTERNAL_PRICE_SOURCES: ExternalPriceSource[] = [
  { id: "alfa-romeo", brand: "ALFA ROMEO", label: "Alfa Romeo fiyat listesi", url: "https://www.alfaromeo.com.tr/alfa-romeo-fiyat-listesi", type: "html" },

  { id: "audi-2025", brand: "AUDI", label: "Audi fiyat listesi (2025)", url: "https://fiyatlistesi.audi.com.tr/2025", type: "html" },
  { id: "audi", brand: "AUDI", label: "Audi fiyat listesi", url: "https://fiyatlistesi.audi.com.tr/", type: "html" },

  { id: "bmw-2025", brand: "BMW", label: "BMW fiyat listesi (2025 MY)", url: "https://www.borusanotomotiv.com/bmw/stage2/fiyat-listesi/static-fiyat-listesi-v2-2025-my.aspx", type: "html" },
  { id: "bmw", brand: "BMW", label: "BMW fiyat listesi", url: "https://www.borusanotomotiv.com/bmw/stage2/fiyat-listesi/static-fiyat-listesi-v2.aspx", type: "html" },

  { id: "byd", brand: "BYD", label: "BYD fiyat listesi", url: "https://www.bydauto.com.tr/fiyat-listesi", type: "html" },
  { id: "chery", brand: "CHERY", label: "Chery sıfır araç fiyatları", url: "https://chery.com.tr/sifir-arac-fiyatlari/", type: "html" },

  { id: "citroen-binek", brand: "CITROEN", label: "Citroën fiyat listesi (Binek)", url: "https://talep.citroen.com.tr/fiyat-listesi/binek", type: "html" },
  { id: "citroen-ticari", brand: "CITROEN", label: "Citroën fiyat listesi (Ticari)", url: "https://talep.citroen.com.tr/fiyat-listesi/ticari", type: "html" },

  { id: "cupra", brand: "CUPRA", label: "Cupra fiyat listesi", url: "https://www.cupraofficial.com.tr/cupra-sahipleri/fiyat-listesi", type: "html" },
  { id: "dacia", brand: "DACIA", label: "Dacia fiyat listesi", url: "https://www.dacia.com.tr/dacia-fiyat-listesi.html", type: "html" },
  { id: "dfsk", brand: "DFSK", label: "DFSK fiyat listesi", url: "https://www.dfsk-tr.com/tr/fiyat-listesi", type: "html" },

  { id: "ds-ds7", brand: "DS", label: "DS7 fiyat listesi", url: "https://talep.dsautomobiles.com.tr/fiyat-listesi-ds7.html", type: "html" },
  { id: "ds-ds4", brand: "DS", label: "DS4 fiyat listesi", url: "https://talep.dsautomobiles.com.tr/fiyat-listesi-ds4.html", type: "html" },

  { id: "fiat", brand: "FIAT", label: "Fiat fiyat listesi", url: "https://www.fiat.com.tr/fiyat-listesi", type: "html" },
  { id: "fiat-professional", brand: "FIAT PROFESSIONAL", label: "Fiat Professional fiyat listesi", url: "https://www.fiat.com.tr/professional/fiyat-listesi", type: "html" },

  { id: "ford-otomobil", brand: "FORD", label: "Ford fiyat listesi (Otomobil)", url: "https://www.ford.com.tr/fiyat-listesi/otomobil", type: "html" },
  { id: "ford-ticari", brand: "FORD", label: "Ford fiyat listesi (Ticari)", url: "https://www.ford.com.tr/fiyat-listesi/ticari", type: "html" },

  { id: "honda", brand: "HONDA", label: "Honda otomobil", url: "https://www.honda.com.tr/otomobil", type: "html" },
  { id: "hyundai", brand: "HYUNDAI", label: "Hyundai araç fiyat listesi", url: "https://www.hyundai.com/tr/tr/arac-satis/arac-fiyat-listesi", type: "html" },

  { id: "jeep", brand: "JEEP", label: "Jeep fiyat listesi", url: "https://www.jeep.com.tr/jeep-fiyat-listesi", type: "html" },
  { id: "kia", brand: "KIA", label: "Kia fiyat listesi", url: "https://www.kia.com/tr/satis-merkezi/fiyat-listesi.html#none", type: "html" },

  { id: "landrover", brand: "LAND ROVER", label: "Land Rover build & price", url: "https://www.landrover.com.tr/build-and-price", type: "html", note: "Sayfa dinamik olabilir; boş gelirse özel parser gerekir." },
  { id: "lexus", brand: "LEXUS", label: "Lexus fiyat listesi", url: "https://turkiye.lexus.com.tr/lexus_fiyat_listesi/lexus-fiyatlistesi.html", type: "html" },

  { id: "mercedes", brand: "MERCEDES-BENZ", label: "Mercedes-Benz fiyat", url: "https://fiyat.mercedes-benz.com.tr/model", type: "html", note: "Sayfa dinamik olabilir; boş gelirse özel parser gerekir." },

  { id: "mg", brand: "MG", label: "MG fiyat listesi", url: "https://www.mg-turkey.com/tr/fiyat-listesi.html", type: "html" },
  { id: "mini", brand: "MINI", label: "MINI fiyat listesi", url: "https://www.mini.com.tr/tr_TR/home/fiyat-listesi.html", type: "html" },

  { id: "nissan-2025", brand: "NISSAN", label: "Nissan fiyat listesi (2025)", url: "https://www.nissan.com.tr/fiyat-listesi/2025-price-list.html", type: "html" },
  { id: "nissan", brand: "NISSAN", label: "Nissan fiyat listesi", url: "https://www.nissan.com.tr/fiyat-listesi.html", type: "html" },

  { id: "opel", brand: "OPEL", label: "Opel fiyat listeleri", url: "https://fiyatlisteleri.opel.com.tr/tum-araclar", type: "html" },
  { id: "peugeot", brand: "PEUGEOT", label: "Peugeot fiyat listesi", url: "https://kampanya.peugeot.com.tr/fiyat-listesi/", type: "html" },

  { id: "renault-binek", brand: "RENAULT", label: "Renault fiyat listesi (Binek)", url: "https://www.renault.com.tr/renault-fiyat-listeleri/binek-arac-fiyat-listesi.html", type: "html" },
  { id: "renault-ticari", brand: "RENAULT", label: "Renault fiyat listesi (Ticari)", url: "https://www.renault.com.tr/renault-fiyat-listeleri/ticari-arac-fiyat-listesi.html", type: "html" },

  { id: "seat", brand: "SEAT", label: "Seat fiyat listesi", url: "https://www.seat.com.tr/firsatlar/fiyat-listesi", type: "html" },
  { id: "skoda", brand: "SKODA", label: "Skoda fiyat listesi", url: "https://www.skoda.com.tr/fiyat-listesi", type: "html" },
  { id: "suzuki", brand: "SUZUKI", label: "Suzuki fiyat listesi", url: "https://www.suzuki.com.tr/tr/otomobil/fiyat-listesi.html", type: "html" },

  { id: "toyota", brand: "TOYOTA", label: "Toyota fiyat listesi", url: "https://turkiye.toyota.com.tr/middle/fiyat-listesi/", type: "html" },

  { id: "vw-binek", brand: "VOLKSWAGEN", label: "VW binek modeller & fiyatlar", url: "https://binekarac.vw.com.tr/tr/modeller-fiyatlar/arac-modelleri.html", type: "html" },
  { id: "vw-ticari-pdf", brand: "VOLKSWAGEN", label: "VW ticari fiyat listesi (PDF)", url: "https://ticariarac.vw.com.tr/fiyat-listesi.pdf", type: "pdf", note: "PDF parsing henüz eklenmedi." },

  { id: "vw-anahtar-teslim-pdf", brand: "VOLKSWAGEN", label: "VW anahtar teslim fiyat listesi (PDF)", url: "https://azure-eu-assets.contentstack.com/v3/assets/blt84e01a6904dbd2e8/blt33add625f1006fde/696e071dd56e4c1a0f5b99db/T%C3%BCrkiye_Tavsiye_Edilen_Anahtar_Teslim_Fiyat_Listesi_2025_Tescil_MY26_19.01.2026_w_BE.pdf", type: "pdf", note: "PDF parsing henüz eklenmedi." },
];

export function getExternalPriceSource(id: string): ExternalPriceSource | null {
  return EXTERNAL_PRICE_SOURCES.find((s) => s.id === id) ?? null;
}
