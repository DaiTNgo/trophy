import ExcelJS from "exceljs";
import { describe, expect, it } from "vite-plus/test";
import { diffPricingTable, diffWardZoning } from "./diff";
import { parsePricingTable } from "./pricing-table";
import { SEED_PRICING_TABLE, SEED_REGIONS } from "./seed-defaults";
import type { WardZoningPayload } from "./types";
import { parseWardZoning } from "./ward-zoning";
import { readWorkbook, WorkbookReadError, writePricingTemplate, writeWardZoningTemplate } from "./xlsx";

const ZONING: WardZoningPayload = {
  wards: [
    { code: "00004", name: "Phường Ba Đình", level: "Phường", provinceCode: "01", provinceName: "Thành phố Hà Nội", region: "NOI_THANH" },
    { code: "07192", name: "Đặc khu Cô Tô", level: "Đặc khu", provinceCode: "22", provinceName: "Tỉnh Quảng Ninh", region: "TINH_CON_LAI" },
  ],
};

describe("template export", () => {
  it("round-trips the active pricing table with an empty diff", async () => {
    const file = await writePricingTemplate(SEED_PRICING_TABLE);
    const parsed = parsePricingTable(await readWorkbook(file));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(diffPricingTable(SEED_PRICING_TABLE, parsed.payload).isEmpty).toBe(true);
  });

  it("round-trips the active ward zoning with an empty diff", async () => {
    const file = await writeWardZoningTemplate(ZONING, [...SEED_REGIONS]);
    const parsed = parseWardZoning(await readWorkbook(file));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(diffWardZoning(ZONING, parsed.payload).isEmpty).toBe(true);
  });

  it("adds a Hướng dẫn sheet, text-formatted code columns and a REGION dropdown", async () => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await writeWardZoningTemplate(ZONING, [...SEED_REGIONS])) as unknown as ArrayBuffer);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(["Phân vùng xã", "Hướng dẫn"]);
    const sheet = workbook.getWorksheet("Phân vùng xã")!;
    expect(sheet.getColumn(1).numFmt).toBe("@");
    expect(sheet.getColumn(4).numFmt).toBe("@");
    expect(sheet.getCell("F2").dataValidation).toMatchObject({
      type: "list",
      formulae: ['"NOI_THANH,NGOAI_THANH,TINH_PHUC_VU,TINH_CON_LAI"'],
    });
  });

  it("rejects a file that is not an xlsx workbook", async () => {
    await expect(readWorkbook(new TextEncoder().encode("not a workbook"))).rejects.toBeInstanceOf(WorkbookReadError);
  });
});
