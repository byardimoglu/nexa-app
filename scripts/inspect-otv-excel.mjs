import path from "node:path";
import XLSX from "xlsx";

const workbookPath = path.join(process.cwd(), "docs", "otv", "OTV_PDF_to_Excel.xlsx");
console.log("Reading:", workbookPath);

const workbook = XLSX.readFile(workbookPath);
const sheetName = workbook.SheetNames[0];
const sheet = workbook.Sheets[sheetName];

const rows = XLSX.utils.sheet_to_json(sheet, { defval: null });

console.log("Sheet:", sheetName);
console.log("Total rows:", rows.length);

if (rows.length === 0) {
  console.log("No rows found.");
  process.exit(0);
}

const firstRow = rows[0];
console.log("First row keys:", Object.keys(firstRow));
console.log("First row values:", firstRow);
