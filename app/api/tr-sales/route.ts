import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import * as fs from "node:fs/promises";
import * as path from "node:path";

export const runtime = "nodejs";

function getNowYearMonth(): { year: number; month: number } {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1 };
}

function clampInt(value: string | null, fallback: number, min: number, max: number) {
  const n = value ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

type BrandSales = {
  brand: string;
  units: number;
};

type TrSalesOk = {
  ok: true;
  year: number;
  month: number;
  monthName: string;
  monthlyRanking: BrandSales[];
  yearlyRanking: BrandSales[];
  latencyMs: number;
};

type TrSalesErr = {
  ok: false;
  error: string;
  latencyMs: number;
};

function normalizeTr(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[ç]/g, "c")
    .replace(/[ğ]/g, "g")
    .replace(/[ı]/g, "i")
    .replace(/[ö]/g, "o")
    .replace(/[ş]/g, "s")
    .replace(/[ü]/g, "u")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseUnits(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return 0;
  const cleaned = value
    .replace(/\./g, "")
    .replace(/,/g, "")
    .replace(/\s+/g, "")
    .trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

const MONTH_NAMES = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
] as const;

async function findLatestAvailableMonth(year: number, maxMonth: number): Promise<number | null> {
  const safeMax = Math.max(1, Math.min(12, maxMonth));
  for (let m = safeMax; m >= 1; m -= 1) {
    try {
      await resolveMonthlyPath(year, m);
      return m;
    } catch {
      // continue
    }
  }
  return null;
}

async function readExcelFile(relativePath: string): Promise<Buffer> {
  const fullPath = path.join(process.cwd(), relativePath);
  try {
    await fs.access(fullPath);
  } catch {
    throw new Error(`Excel dosyası bulunamadı: ${relativePath}`);
  }
  const buf = await fs.readFile(fullPath);
  return buf;
}

async function resolveMonthlyPath(year: number, month: number): Promise<string> {
  const monthPadded = String(month).padStart(2, "0");
  const canonical = path.join("data", "tr-sales", `monthly-${year}-${monthPadded}.xlsx`);
  const canonicalFull = path.join(process.cwd(), canonical);

  try {
    await fs.access(canonicalFull);
    return canonical;
  } catch {
    // Devam edip fallback arayacağız.
  }

  const dirRel = path.join("data", "tr-sales");
  const dirFull = path.join(process.cwd(), dirRel);

  let files: string[];
  try {
    files = await fs.readdir(dirFull);
  } catch {
    throw new Error(`Excel klasörü bulunamadı: ${dirRel}`);
  }

  const targetYear = String(year);
  const safeMonthIndex = Math.max(1, Math.min(12, month));
  const monthName = MONTH_NAMES[safeMonthIndex - 1];
  const monthNorm = normalizeTr(monthName);

  const candidates = files.filter((name) => name.toLowerCase().endsWith(".xlsx"));
  const matched = candidates.find((name) => {
    const norm = normalizeTr(name);
    // Aylık dosya: ilgili yıl + ay adı geçsin, ancak "ocak aralik" (yıllık kapsam) içermesin.
    if (!norm.includes(targetYear) || !norm.includes(monthNorm)) return false;
    if (norm.includes("ocak") && norm.includes("aralik")) return false;
    return true;
  });

  if (!matched) {
    throw new Error(
      `Excel dosyası bulunamadı: ${canonical} (veya adında '${targetYear}' ve '${monthName}' geçen bir .xlsx)`,
    );
  }

  return path.join("data", "tr-sales", matched);
}

async function resolveYearlyPath(year: number): Promise<string> {
  const canonical = path.join("data", "tr-sales", `yearly-${year}.xlsx`);
  const canonicalFull = path.join(process.cwd(), canonical);

  try {
    await fs.access(canonicalFull);
    return canonical;
  } catch {
    // Devam edip fallback arayacağız.
  }

  const dirRel = path.join("data", "tr-sales");
  const dirFull = path.join(process.cwd(), dirRel);

  let files: string[];
  try {
    files = await fs.readdir(dirFull);
  } catch {
    throw new Error(`Excel klasörü bulunamadı: ${dirRel}`);
  }

  const targetYear = String(year);
  const candidates = files.filter((name) => name.toLowerCase().endsWith(".xlsx"));
  const matched = candidates.find((name) => {
    const norm = normalizeTr(name);
    // Yıllık dosya: ilgili yıl + "yılı" ve genelde "ocak aralik" ibaresi bulunur.
    if (!norm.includes(targetYear) || !norm.includes("yili")) return false;
    // "Ocak-Aralık" ibaresi varsa bu dosya kesinlikle yıllıktır; yoksa da yıl + yılı şartı yeterli.
    return true;
  });

  if (!matched) {
    throw new Error(
      `Excel dosyası bulunamadı: ${canonical} (veya adında '${targetYear}' ve 'Yılı' geçen bir .xlsx)`,
    );
  }

  return path.join("data", "tr-sales", matched);
}

function extractBrandTotalsFromWorkbook(buffer: Buffer): BrandSales[] {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, raw: false });

  // Find header row (contains MARKA)
  let startRow = -1;
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row) continue;
    const firstCell = typeof row[0] === "string" ? row[0] : "";
    if (normalizeTr(firstCell) === "marka") {
      startRow = i + 1;
      break;
    }
  }
  if (startRow === -1) {
    return [];
  }

  const result: BrandSales[] = [];

  for (let i = startRow; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row) continue;
    const brandRaw = row[0];
    const brand = typeof brandRaw === "string" ? brandRaw.trim() : "";
    if (!brand) continue;
    const normBrand = normalizeTr(brand);
    if (normBrand === "toplam" || normBrand === "genel toplam") break;

    // Use the last non-empty cell in the row as total units.
    let units = 0;
    for (let j = row.length - 1; j >= 1; j -= 1) {
      if (row[j] == null || row[j] === "") continue;
      units = parseUnits(row[j]);
      if (units > 0) break;
    }

    if (units <= 0) continue;
    result.push({ brand, units });
  }

  result.sort((a, b) => b.units - a.units);
  return result;
}
// Yıl başından seçilen aya kadar olan kümülatif toplamları, aylık dosyaları toplayarak hesaplar.
async function buildYearToDateRankingFromMonthly(
  year: number,
  upToMonth: number,
  currentMonthIndex: number,
  currentMonthly: BrandSales[],
): Promise<BrandSales[]> {
  const safeUpTo = Math.max(1, Math.min(12, upToMonth));
  const totals = new Map<string, number>();

  const addRanking = (ranking: BrandSales[] | null | undefined) => {
    if (!ranking) return;
    for (const row of ranking) {
      const prev = totals.get(row.brand) ?? 0;
      totals.set(row.brand, prev + row.units);
    }
  };

  for (let m = 1; m <= safeUpTo; m += 1) {
    if (m === currentMonthIndex) {
      addRanking(currentMonthly);
      continue;
    }
    try {
      const rel = await resolveMonthlyPath(year, m);
      const buf = await readExcelFile(rel);
      const ranking = extractBrandTotalsFromWorkbook(buf);
      addRanking(ranking);
    } catch {
      // İlgili ay için dosya yoksa sessizce atla.
    }
  }

  const result: BrandSales[] = [];
  for (const [brand, units] of totals.entries()) {
    if (units > 0) result.push({ brand, units });
  }
  result.sort((a, b) => b.units - a.units);
  return result;
}

export async function GET(req: Request) {
  const startedAt = Date.now();

  try {
    const { searchParams } = new URL(req.url);
    const now = getNowYearMonth();
    const year = clampInt(searchParams.get("year"), now.year, 2000, 2100);

    // Month behavior:
    // - If month is provided: use it as-is (explicit monthly view).
    // - If month is omitted: auto-pick the latest available month within the current year-to-date window.
    const monthParam = searchParams.get("month");
    const ytdMaxMonth = year === now.year ? now.month : 12;

    let safeMonthIndex: number;
    if (monthParam != null) {
      safeMonthIndex = clampInt(monthParam, 1, 1, 12);
    } else {
      const latest = await findLatestAvailableMonth(year, ytdMaxMonth);
      safeMonthIndex = latest ?? clampInt(null, ytdMaxMonth, 1, 12);
    }

    const monthlyRel = await resolveMonthlyPath(year, safeMonthIndex);

    let yearlyRel: string | null = null;
    try {
      yearlyRel = await resolveYearlyPath(year);
    } catch {
      yearlyRel = null;
    }

    // 1) Aylık rapor dosyasını oku.
    const monthlyBuffer = await readExcelFile(monthlyRel);
    const monthlyRanking = extractBrandTotalsFromWorkbook(monthlyBuffer);

    // 2) Yıl başından seçilen aya kadar olan kümülatif toplamları, aylık dosyaları toplayarak hesapla.
    let yearlyRanking: BrandSales[];
    const ytdRanking = await buildYearToDateRankingFromMonthly(year, safeMonthIndex, safeMonthIndex, monthlyRanking);

    if (ytdRanking.length > 0) {
      yearlyRanking = ytdRanking;
    } else if (yearlyRel) {
      // Hiç veri bulunamazsa, mümkünse yıllık dosyadan toplamları kullan.
      const yearlyBuffer = await readExcelFile(yearlyRel);
      yearlyRanking = extractBrandTotalsFromWorkbook(yearlyBuffer);
    } else {
      // Son çare: sadece seçilen ayın verisini kullan.
      yearlyRanking = monthlyRanking;
    }
    const monthName = MONTH_NAMES[safeMonthIndex - 1];

    const body: TrSalesOk = {
      ok: true,
      year,
      month: safeMonthIndex,
      monthName,
      monthlyRanking,
      yearlyRanking,
      latencyMs: Date.now() - startedAt,
    };

    return NextResponse.json(body);
  } catch (e) {
    const errBody: TrSalesErr = {
      ok: false,
      error: e instanceof Error ? e.message : "Unknown error",
      latencyMs: Date.now() - startedAt,
    };
    return NextResponse.json(errBody, { status: 500 });
  }
}
