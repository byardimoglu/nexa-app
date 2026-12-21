export function normalizeBrandForLogo(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

const BRAND_LOGO_MAP: Record<string, string> = {
  // Core volume brands
  renault: "/brand-logos/renault.webp",
  toyota: "/brand-logos/toyota.webp",
  volkswagen: "/brand-logos/volkswagen.webp",
  fiat: "/brand-logos/fiat.webp",
  ford: "/brand-logos/ford.webp",
  hyundai: "/brand-logos/hyundai.webp",
  byd: "/brand-logos/byd.webp",
  opel: "/brand-logos/opel.webp",
  citroen: "/brand-logos/citroen.webp",
  peugeot: "/brand-logos/peugeot.webp",
  nissan: "/brand-logos/nissan.webp",
  chery: "/brand-logos/chery.webp",
  dacia: "/brand-logos/dacia.webp",

  // Premium / other
  audi: "/brand-logos/audi.webp",
  bmw: "/brand-logos/bmw.webp",
  kia: "/brand-logos/kia.webp",
  tesla: "/brand-logos/tesla.webp",
  honda: "/brand-logos/honda.webp",
  mini: "/brand-logos/mini.webp",
  jeep: "/brand-logos/jeep.webp",
  cupra: "/brand-logos/cupra.webp",
  suzuki: "/brand-logos/suzuki.webp",
  isuzu: "/brand-logos/isuzu.webp",
  mg: "/brand-logos/mg.webp",
  alfaromeo: "/brand-logos/alfa-romeo.webp",
  ds: "/brand-logos/ds-automobiles.webp",
  dsautomobiles: "/brand-logos/ds-automobiles.webp",
  landrover: "/brand-logos/land-rover.webp",
  subaru: "/brand-logos/subaru.webp",
  lexus: "/brand-logos/lexus.webp",
  maxus: "/brand-logos/maxus.webp",
  maserati: "/brand-logos/maserati.webp",

  // Variants / aliases
  mercedesbenz: "/brand-logos/mercedes.webp",
  mercedes: "/brand-logos/mercedes.webp",
  skoda: "/brand-logos/skoda.webp",
  volvo: "/brand-logos/volvo.webp",

  // Additional brands seen in dashboard/reports
  dfsk: "/brand-logos/dfsk.webp",
  gazelle: "/brand-logos/gaz.webp",
  leapmotor: "/brand-logos/leapmotor.webp",
  nieve: "/brand-logos/nieve.webp",
  seat: "/brand-logos/seat.webp",
  skywell: "/brand-logos/skywell.webp",
  ssangyong: "/brand-logos/ssangyong.webp",
  kgmobilityssangyong: "/brand-logos/ssangyong.webp",
  togg: "/brand-logos/togg-logo.webp",
  vw: "/brand-logos/volkswagen.webp",
  voyah: "/brand-logos/voyah.webp",
  yudo: "/brand-logos/yudo.webp",
};

export function getBrandLogoSrc(brand: string | null | undefined): string | null {
  if (!brand) return null;

  const norm = normalizeBrandForLogo(brand);
  if (!norm) return null;

  // Direct match first.
  if (BRAND_LOGO_MAP[norm]) return BRAND_LOGO_MAP[norm];

  // Fallback: use longest prefix match so that values like
  // "renaultclio" or "mercedesbenzgla" still resolve.
  let bestKey: string | null = null;
  for (const key of Object.keys(BRAND_LOGO_MAP)) {
    if (!key) continue;
    if (!norm.startsWith(key)) continue;
    if (!bestKey || key.length > bestKey.length) bestKey = key;
  }

  return bestKey ? BRAND_LOGO_MAP[bestKey] : null;
}
