// Regenerates the seed pricing workbooks in seed/pricing/ from their reviewed sources:
//   - pricing table: SEED_PRICING_TABLE (from docs/Tham số tính giá luồng bán hàng tự động.xlsx - Sheet2.csv)
//   - ward zoning: seed/pricing/wards-source.csv (from docs/DS xã-phường 5-11-26.xls; Cô Tô 07192 → TINH_CON_LAI)
// Usage: pnpm --filter backend seed:pricing:build
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parsePricingTable } from "../src/lib/pricing/pricing-table";
import { SEED_PRICING_TABLE } from "../src/lib/pricing/seed-defaults";
import type { WardZoningPayload } from "../src/lib/pricing/types";
import { parseWardZoning } from "../src/lib/pricing/ward-zoning";
import { readWorkbook, writePricingTemplate, writeWardZoningTemplate } from "../src/lib/pricing/xlsx";

const seedDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../seed/pricing");

function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows.filter((cells) => cells.some(Boolean));
}

async function main() {
  const [header, ...records] = parseCsv(await readFile(path.join(seedDir, "wards-source.csv"), "utf8"));
  const column = (name: string) => header!.indexOf(name);
  const zoning: WardZoningPayload = {
    wards: records.map((record) => ({
      code: record[column("ward_code")]!,
      name: record[column("ward_name")]!,
      level: record[column("ward_level")]!,
      provinceCode: record[column("province_code")]!,
      provinceName: record[column("province_name")]!,
      region: record[column("region")]!,
    })),
  };

  const pricingFile = await writePricingTemplate(SEED_PRICING_TABLE);
  const zoningFile = await writeWardZoningTemplate(zoning, SEED_PRICING_TABLE.regions);

  // Guard: the generated files must parse back to the same data.
  const pricing = parsePricingTable(await readWorkbook(pricingFile));
  const wards = parseWardZoning(await readWorkbook(zoningFile));
  if (!pricing.ok) throw new Error(`pricing seed invalid: ${JSON.stringify(pricing.errors.slice(0, 5))}`);
  if (!wards.ok) throw new Error(`ward seed invalid: ${JSON.stringify(wards.errors.slice(0, 5))}`);

  await writeFile(path.join(seedDir, "bang-gia.xlsx"), pricingFile);
  await writeFile(path.join(seedDir, "phan-vung-xa.xlsx"), zoningFile);
  console.log(
    `Wrote bang-gia.xlsx (${pricing.payload.rows.length} rows) and phan-vung-xa.xlsx (${wards.payload.wards.length} wards).`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
