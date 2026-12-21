import fs from "node:fs";
import path from "node:path";
import XLSX from "xlsx";

const rootDir = process.cwd();
const xlsxPath = path.join(rootDir, "docs", "otv", "OTV_PDF_to_Excel.xlsx");
const xlsPath = path.join(rootDir, "docs", "otv", "OTV_PDF_to_Excel.xls");

const workbookPath = fs.existsSync(xlsxPath) ? xlsxPath : fs.existsSync(xlsPath) ? xlsPath : null;

if (!workbookPath) {
  console.error("Excel dosyası bulunamadı. Şu pathlerden biri mevcut olmalı:");
  console.error(" -", xlsxPath);
  console.error(" -", xlsPath);
  process.exit(1);
}

console.log("Reading:", workbookPath);

const workbook = XLSX.readFile(workbookPath);
const sheet = workbook.Sheets["OTV_PDF_Tablosu"] ?? workbook.Sheets[workbook.SheetNames[0]];

if (!sheet) {
  console.error("Çalışma sayfası bulunamadı.");
  process.exit(1);
}

const rows = XLSX.utils.sheet_to_json(sheet, { defval: null });

function toNumber(value) {
  if (value == null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const s = String(value).replace(/\./g, "").replace(/,/g, ".").trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function detectEngineType(desc) {
  const s = (desc ?? "").toString().toLowerCase();
  if (s.includes("plug-in")) return "PLUG_IN";
  if (s.includes("hibrit") || s.includes("hybrid")) return "HYBRID";
  if (s.includes("elektrik")) return "EV";
  return "ICE";
}

function parseRanges(desc, engineType) {
  const raw = (desc ?? "").toString();
  const s = raw.toLowerCase().replace(/\s+/g, "");

  let engineMin = 0;
  let engineMax = 10000;
  let electricPowerMin = null;
  let electricPowerMax = null;

  if (engineType === "EV") {
    // Örnek: "motor gücü ≤160kW" veya "motor gücü >160kW"
    let m = s.match(/≤(\d+)kw/);
    if (m) {
      electricPowerMin = 0;
      electricPowerMax = Number(m[1]);
    }
    m = s.match(/(\d+)<kw≤(\d+)/);
    if (m) {
      electricPowerMin = Number(m[1]);
      electricPowerMax = Number(m[2]);
    }
    m = s.match(/>(\d+)kw/);
    if (m) {
      electricPowerMin = Number(m[1]);
      electricPowerMax = null;
    }

    // EV için cc sabit 0 kabul edilir.
    engineMin = 0;
    engineMax = 0;

    return { engineMin, engineMax, electricPowerMin, electricPowerMax };
  }

  // ICE / HYBRID / PLUG_IN için cc aralığını yorumla
  let m = s.match(/≤(\d+)cc/);
  if (m) {
    engineMin = 0;
    engineMax = Number(m[1]);
    return { engineMin, engineMax, electricPowerMin, electricPowerMax };
  }

  m = s.match(/(\d+)<cc≤(\d+)/);
  if (m) {
    engineMin = Number(m[1]);
    engineMax = Number(m[2]);
    return { engineMin, engineMax, electricPowerMin, electricPowerMax };
  }

  m = s.match(/>(\d+)cc/);
  if (m) {
    engineMin = Number(m[1]);
    engineMax = 10000;
    return { engineMin, engineMax, electricPowerMin, electricPowerMax };
  }

  // Hiçbir desen uymadıysa geniş aralık bırak.
  return { engineMin, engineMax, electricPowerMin, electricPowerMax };
}

const rules = [];

for (const row of rows) {
  const desc = row["Motor / Araç Tanımı"];
  const matrahMin = toNumber(row["Matrah Min (TL)"]); 
  let matrahMax = toNumber(row["Matrah Max (TL)"]); 
  const otvPercent = toNumber(row["ÖTV Oranı (%)"]);

  if (matrahMin == null || otvPercent == null) {
    console.warn("Satır atlandı (eksik alan):", row);
    continue;
  }

  // Üst sınır boş bırakılmışsa ("X TL ve üzeri" gibi), pratikte dar bir aralık
  // tanımlamak için matrahMax'i matrahMin'e eşitle.
  if (matrahMax == null) {
    matrahMax = matrahMin;
  }

  const engineType = detectEngineType(desc);
  const { engineMin, engineMax, electricPowerMin, electricPowerMax } = parseRanges(desc, engineType);

  rules.push({
    description: desc ?? null,
    engineType,
    engineMin,
    engineMax,
    electricPowerMin,
    electricPowerMax,
    matrahMin,
    matrahMax,
    otvRate: otvPercent / 100,
  });
}

// db/otv_rules.json artık grup tabanlı (schemaVersion 2) ve elle, Karar metnine göre
// tutuluyor. Bu betik eski düz formatı üretir; o dosyanın üzerine yazmamalı.
const rulesPath = path.join(rootDir, "db", "otv_rules.json");
let currentSchema = null;
try {
  const current = JSON.parse(fs.readFileSync(rulesPath, "utf8"));
  if (current && !Array.isArray(current)) currentSchema = current.schemaVersion ?? null;
} catch {
  // dosya yoksa ya da okunamıyorsa eski davranış geçerli
}

const outPath =
  currentSchema != null && currentSchema >= 2
    ? path.join(rootDir, "db", "otv_rules.excel-import.json")
    : rulesPath;

fs.writeFileSync(outPath, JSON.stringify(rules, null, 2), "utf8");
console.log(`Yazıldı: ${outPath} (kural sayısı: ${rules.length})`);
if (outPath !== rulesPath) {
  console.log(
    "Not: db/otv_rules.json grup tabanlı (schemaVersion 2) olduğu için değiştirilmedi. " +
      "Bu çıktı yalnızca karşılaştırma içindir; kuralları docs/otv/README.md'deki adımlarla güncelleyin.",
  );
}
