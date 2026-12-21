/**
 * Müşteri ekleme / düzenleme formunun ortak kuralları.
 * Müşteriler sayfası ve arama penceresindeki hızlı kayıt aynı alanları,
 * aynı dönüşümleri ve aynı zorunlu alan listesini kullanır.
 */

export type CustomerType = "individual" | "corporate";

export type CustomerForm = {
  first_name: string;
  last_name: string;
  company_name: string;
  tckn: string;
  tax_office: string;
  tax_number: string;
  phone: string;
  email: string;
  address: string;
  district: string;
  city: string;
};

export const EMPTY_CUSTOMER_FORM: CustomerForm = {
  first_name: "",
  last_name: "",
  company_name: "",
  tckn: "",
  tax_office: "",
  tax_number: "",
  phone: "",
  email: "",
  address: "",
  district: "",
  city: "",
};

export const TURKEY_CITIES = [
  "Adana",
  "Adıyaman",
  "Afyonkarahisar",
  "Ağrı",
  "Amasya",
  "Ankara",
  "Antalya",
  "Artvin",
  "Aydın",
  "Balıkesir",
  "Bilecik",
  "Bingöl",
  "Bitlis",
  "Bolu",
  "Burdur",
  "Bursa",
  "Çanakkale",
  "Çankırı",
  "Çorum",
  "Denizli",
  "Diyarbakır",
  "Edirne",
  "Elazığ",
  "Erzincan",
  "Erzurum",
  "Eskişehir",
  "Gaziantep",
  "Giresun",
  "Gümüşhane",
  "Hakkâri",
  "Hatay",
  "Isparta",
  "Mersin",
  "İstanbul",
  "İzmir",
  "Kars",
  "Kastamonu",
  "Kayseri",
  "Kırklareli",
  "Kırşehir",
  "Kocaeli",
  "Konya",
  "Kütahya",
  "Malatya",
  "Manisa",
  "Kahramanmaraş",
  "Mardin",
  "Muğla",
  "Muş",
  "Nevşehir",
  "Niğde",
  "Ordu",
  "Rize",
  "Sakarya",
  "Samsun",
  "Siirt",
  "Sinop",
  "Sivas",
  "Tekirdağ",
  "Tokat",
  "Trabzon",
  "Tunceli",
  "Şanlıurfa",
  "Uşak",
  "Van",
  "Yozgat",
  "Zonguldak",
  "Aksaray",
  "Bayburt",
  "Karaman",
  "Kırıkkale",
  "Batman",
  "Şırnak",
  "Bartın",
  "Ardahan",
  "Iğdır",
  "Yalova",
  "Karabük",
  "Kilis",
  "Osmaniye",
  "Düzce",
] as const;

export function digitsOnly(value: string): string {
  return value.replace(/\D+/g, "");
}

export function toUpperTR(value: string): string {
  return value.toLocaleUpperCase("tr-TR");
}

export function toTitleTR(value: string): string {
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (!trimmed) return "";

  const lower = trimmed.toLocaleLowerCase("tr-TR");
  const words = lower.split(" ");

  return words
    .map((word) =>
      word
        .split("-")
        .map((part) => {
          if (!part) return part;
          return part.slice(0, 1).toLocaleUpperCase("tr-TR") + part.slice(1);
        })
        .join("-"),
    )
    .join(" ");
}

/**
 * Yazarken kullanılan baş harf büyütme: toTitleTR gibi kırpmaz, böylece kelime
 * arasına boşluk yazılabilir ("Eyüp Sultan"). Kayıtta toTitleTR uygulanır.
 */
export function toTitleTRInput(value: string): string {
  return value
    .replace(/^\s+/, "")
    .replace(/\s{2,}/g, " ")
    .toLocaleLowerCase("tr-TR")
    .replace(/(^|[\s-])([^\s-])/g, (_, sep: string, ch: string) => sep + ch.toLocaleUpperCase("tr-TR"));
}

export function formatTRPhone(value: string): string {
  const digits = digitsOnly(value);
  if (!digits) return "";

  let d = digits;

  // Accept +90 or 90XXXXXXXXXX and normalize to 0XXXXXXXXXX
  if (d.startsWith("90") && d.length >= 12) {
    d = `0${d.slice(2)}`;
  }

  // If user entered 10 digits without leading 0, add 0 once length is sufficient.
  if (!d.startsWith("0") && d.length >= 10) {
    d = `0${d}`;
  }

  d = d.slice(0, 11);

  // If still not in 0XXXXXXXXXX form (partial), keep raw digits.
  if (!d.startsWith("0")) return d;

  const groups = [1, 3, 3, 2, 2];
  const out: string[] = [];
  let idx = 0;
  for (const g of groups) {
    if (idx >= d.length) break;
    out.push(d.slice(idx, idx + g));
    idx += g;
  }
  return out.join(" ");
}

/** Boş kalan zorunlu alanların ekranda gösterilecek adları. Boş dizi: form kaydedilebilir. */
export function customerFormMissing(form: CustomerForm, type: CustomerType): string[] {
  const missing: string[] = [];

  if (!form.phone.trim()) missing.push("Telefon");
  if (!form.email.trim()) missing.push("E-posta");
  if (!form.address.trim()) missing.push("Adres");
  if (!form.district.trim()) missing.push("İlçe");
  if (!form.city.trim()) missing.push("İl");

  if (!form.first_name.trim()) missing.push(type === "corporate" ? "Yetkili ad" : "Ad");
  if (!form.last_name.trim()) missing.push(type === "corporate" ? "Yetkili soyad" : "Soyad");

  if (type === "individual") {
    if (digitsOnly(form.tckn).length !== 11) missing.push("TCKN (11 hane)");
  } else {
    if (!form.company_name.trim()) missing.push("Firma unvanı");
    if (!form.tax_office.trim()) missing.push("Vergi dairesi");
    if (digitsOnly(form.tax_number).length < 10) missing.push("Vergi numarası (en az 10 hane)");
  }

  return missing;
}

/**
 * /api/customers gövdesi (tip hariç): alanlar biçimlenir, adres / ilçe / il
 * kayıtta tek alanda satır satır tutulur.
 */
export function customerFormPayload(form: CustomerForm, type: CustomerType) {
  const first_name = toUpperTR(form.first_name).trim();
  const last_name = toUpperTR(form.last_name).trim();
  const company_name = toUpperTR(form.company_name).trim();
  const tax_office = toUpperTR(form.tax_office).trim();
  const phone = formatTRPhone(form.phone).trim();
  const address = [toUpperTR(form.address).trim(), toTitleTR(form.district).trim(), form.city.trim()]
    .filter(Boolean)
    .join("\n");

  return {
    first_name,
    last_name,
    company_name: type === "corporate" ? company_name : undefined,
    tckn: type === "individual" ? digitsOnly(form.tckn) : undefined,
    tax_office: type === "corporate" ? tax_office : undefined,
    tax_number: type === "corporate" ? digitsOnly(form.tax_number) : undefined,
    phone,
    email: form.email.trim(),
    address,
  };
}

/** Firma unvanında geçen sözcükler: bunlardan biri varsa metin kişi adı sayılmaz. */
const COMPANY_WORDS = new Set([
  "aş",
  "as",
  "ltd",
  "şti",
  "sti",
  "limited",
  "anonim",
  "şirketi",
  "holding",
  "tic",
  "ticaret",
  "san",
  "sanayi",
  "lojistik",
  "otomotiv",
  "inşaat",
  "turizm",
  "grup",
  "group",
  "filo",
  "kiralama",
  "leasing",
  "taşımacılık",
  "nakliyat",
  "gıda",
  "enerji",
  "yatırım",
]);

function looksLikeCompany(query: string): boolean {
  return query
    .toLocaleLowerCase("tr-TR")
    .split(/\s+/g)
    .map((t) => t.replace(/[.,()]/g, ""))
    .some((t) => COMPANY_WORDS.has(t));
}

/** Aranan metne bakarak tip tahmini: 11 hane TCKN, 10 hane vergi no, firma sözcüğü, iki kelime ad soyad. */
export function inferCustomerType(query: string): CustomerType {
  const q = query.trim();
  const digits = digitsOnly(q);
  const tokens = q.split(/\s+/g).filter(Boolean);

  if (digits.length === 11) return "individual";
  if (digits.length >= 10) return "corporate";
  if (looksLikeCompany(q)) return "corporate";
  if (tokens.length >= 2) return "individual";
  return "corporate";
}

/** Aranan metni forma taşır: ad soyad / TCKN ya da firma unvanı / vergi no. */
export function prefillCustomerForm(
  prev: CustomerForm,
  query: string,
  type: CustomerType,
): CustomerForm {
  const q = query.trim();
  if (!q) return prev;

  const digits = digitsOnly(q);
  const tokens = q.split(/\s+/g).filter(Boolean);

  if (type === "individual") {
    // Yalnızca rakam yazıldıysa ad alanlarına dokunma.
    if (digits && digits.length === q.replace(/\s+/g, "").length) {
      return { ...prev, tckn: digits.length === 11 ? digits : prev.tckn };
    }
    const first_name = tokens[0] ?? "";
    const last_name = tokens.slice(1).join(" ");
    return {
      ...prev,
      first_name: first_name ? toUpperTR(first_name) : prev.first_name,
      last_name: last_name ? toUpperTR(last_name) : prev.last_name,
      tckn: digits.length === 11 ? digits : prev.tckn,
    };
  }

  return {
    ...prev,
    company_name: digits ? prev.company_name : toUpperTR(q),
    tax_number: digits.length >= 10 ? digits : prev.tax_number,
  };
}
