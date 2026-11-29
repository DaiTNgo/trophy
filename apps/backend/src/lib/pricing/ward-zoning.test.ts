import { describe, expect, it } from "vite-plus/test";
import { checkPricingAgainstZoning, checkZoningAgainstPricing } from "./cross-check";
import { diffPricingTable, diffWardZoning } from "./diff";
import { SEED_PRICING_TABLE } from "./seed-defaults";
import type { CellValue, SheetGrid } from "./sheet-grid";
import type { Ward, WardZoningPayload } from "./types";
import { parseWardZoning } from "./ward-zoning";

const HEADER = [
  "Mã [WARD_CODE]",
  "Tên [WARD_NAME]",
  "Cấp [WARD_LEVEL]",
  "Mã TP [PROVINCE_CODE]",
  "Tỉnh / Thành Phố [PROVINCE_NAME]",
  "Vùng [REGION]",
];

const wardSheet = (rows: CellValue[][]): SheetGrid => ({ name: "Phân vùng xã", rows: [HEADER, ...rows] });

const ward = (code: string, name: string, region: string, provinceCode = "01", provinceName = "Thành phố Hà Nội"): Ward => ({
  code,
  name,
  level: name.split(" ")[0]!,
  provinceCode,
  provinceName,
  region,
});

const BA_DINH = ward("00004", "Phường Ba Đình", "NOI_THANH");
const CO_TO = ward("07192", "Đặc khu Cô Tô", "TINH_CON_LAI", "22", "Tỉnh Quảng Ninh");

describe("ward zoning workbook", () => {
  it("left-pads a ward code that Excel turned into the number 4 to 00004", () => {
    const result = parseWardZoning([wardSheet([[4, "Phường Ba Đình", "Phường", 1, "Thành phố Hà Nội", "NOI_THANH"]])]);
    expect(result).toEqual({ ok: true, payload: { wards: [BA_DINH] } });
  });

  it("collapses a line break inside a ward name", () => {
    const result = parseWardZoning([wardSheet([["00070", "Phường \nHoàn Kiếm", "Phường", "01", "Thành phố Hà Nội", "NOI_THANH"]])]);
    expect(result.ok && result.payload.wards[0]!.name).toBe("Phường Hoàn Kiếm");
  });

  it("rejects a ward row with an empty region and reports the row", () => {
    const result = parseWardZoning([wardSheet([["00004", "Phường Ba Đình", "Phường", "01", "Thành phố Hà Nội", ""]])]);
    expect(result).toEqual({
      ok: false,
      errors: [expect.objectContaining({ row: 2, column: "REGION", code: "region_missing" })],
    });
  });

  it("rejects a duplicate ward code listing both rows", () => {
    const result = parseWardZoning([
      wardSheet([
        ["00004", "Phường Ba Đình", "Phường", "01", "Thành phố Hà Nội", "NOI_THANH"],
        ["00004", "Phường Ba Đình", "Phường", "01", "Thành phố Hà Nội", "NOI_THANH"],
      ]),
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.map((error) => [error.row, error.code])).toEqual([
      [2, "ward_code_duplicate"],
      [3, "ward_code_duplicate"],
    ]);
    expect(result.errors[0]!.message).toContain("2, 3");
  });

  it("rejects a province code mapped to two province names", () => {
    const result = parseWardZoning([
      wardSheet([
        ["00004", "Phường Ba Đình", "Phường", "01", "Thành phố Hà Nội", "NOI_THANH"],
        ["00008", "Phường Ngọc Hà", "Phường", "01", "Hà Nội", "NOI_THANH"],
      ]),
    ]);
    expect(result.ok ? [] : result.errors.map((error) => error.code)).toEqual(["province_name_mismatch"]);
  });

  it("reports a text coefficient-style mistake and a missing region together", () => {
    const result = parseWardZoning([
      wardSheet([
        ["ABC", "Phường Ba Đình", "Phường", "01", "Thành phố Hà Nội", "NOI_THANH"],
        ["00008", "Phường Ngọc Hà", "Phường", "01", "Thành phố Hà Nội", null],
      ]),
    ]);
    expect(result.ok ? [] : result.errors.map((error) => [error.row, error.code])).toEqual([
      [2, "ward_code_invalid"],
      [3, "region_missing"],
    ]);
  });
});

describe("cross-file region consistency", () => {
  it("rejects zoning that uses region DA_NANG absent from the active pricing table", () => {
    const zoning: WardZoningPayload = { wards: [BA_DINH, ward("20194", "Phường Hải Châu", "DA_NANG", "48", "Thành phố Đà Nẵng")] };
    const errors = checkZoningAgainstPricing(zoning, SEED_PRICING_TABLE);
    expect(errors).toEqual([expect.objectContaining({ code: "region_unknown", column: "REGION" })]);
    expect(errors[0]!.message).toContain("20194 Phường Hải Châu");
  });

  it("rejects a pricing table that drops NGOAI_THANH while 184 wards use it", () => {
    const zoning: WardZoningPayload = {
      wards: Array.from({ length: 184 }, (_, index) =>
        ward(String(100 + index).padStart(5, "0"), `Xã ${index}`, "NGOAI_THANH"),
      ),
    };
    const pricing = {
      ...SEED_PRICING_TABLE,
      regions: SEED_PRICING_TABLE.regions.filter((region) => region !== "NGOAI_THANH"),
    };
    const errors = checkPricingAgainstZoning(pricing, zoning);
    expect(errors).toEqual([expect.objectContaining({ code: "region_in_use", column: "REGION_NGOAI_THANH" })]);
    expect(errors[0]!.message).toContain("184 xã");
  });

  it("accepts consistent files in both directions", () => {
    const zoning = { wards: [BA_DINH, CO_TO] };
    expect(checkZoningAgainstPricing(zoning, SEED_PRICING_TABLE)).toEqual([]);
    expect(checkPricingAgainstZoning(SEED_PRICING_TABLE, zoning)).toEqual([]);
  });
});

describe("diffs", () => {
  it("lists Cô Tô moving from TINH_CON_LAI to TINH_PHUC_VU with 0 added and 0 removed", () => {
    const diff = diffWardZoning({ wards: [BA_DINH, CO_TO] }, { wards: [BA_DINH, { ...CO_TO, region: "TINH_PHUC_VU" }] });
    expect(diff).toMatchObject({ isEmpty: false, addedCount: 0, removedCount: 0, regionChangedCount: 1 });
    expect(diff.regionChanged).toEqual([
      { code: "07192", name: "Đặc khu Cô Tô", provinceName: "Tỉnh Quảng Ninh", fromRegion: "TINH_CON_LAI", toRegion: "TINH_PHUC_VU" },
    ]);
  });

  it("counts added and removed wards", () => {
    const diff = diffWardZoning({ wards: [BA_DINH] }, { wards: [CO_TO] });
    expect(diff).toMatchObject({ addedCount: 1, removedCount: 1, added: [CO_TO], removed: [BA_DINH] });
  });

  it("treats every ward as added when nothing is active yet", () => {
    expect(diffWardZoning(null, { wards: [BA_DINH] })).toMatchObject({ addedCount: 1, isEmpty: false });
  });

  it("reports a changed season factor and coefficient", () => {
    const next = structuredClone(SEED_PRICING_TABLE);
    next.seasonFactorBps = 11000;
    next.rows[0]!.coefficients.NOI_THANH = 22000;
    const diff = diffPricingTable(SEED_PRICING_TABLE, next);
    expect(diff.seasonFactor).toEqual({ fromBps: 10000, toBps: 11000 });
    expect(diff.rowsChanged).toEqual([
      expect.objectContaining({ key: "1-10|1-2", changes: [{ region: "NOI_THANH", fromBps: 21000, toBps: 22000 }] }),
    ]);
  });

  it("reports added and removed region columns", () => {
    const next = structuredClone(SEED_PRICING_TABLE);
    next.regions = [...next.regions.filter((region) => region !== "TINH_CON_LAI"), "DA_NANG"];
    for (const row of next.rows) {
      delete row.coefficients.TINH_CON_LAI;
      row.coefficients.DA_NANG = 15000;
    }
    const diff = diffPricingTable(SEED_PRICING_TABLE, next);
    expect(diff.regionsAdded).toEqual(["DA_NANG"]);
    expect(diff.regionsRemoved).toEqual(["TINH_CON_LAI"]);
  });

  it("is empty for identical pricing tables", () => {
    expect(diffPricingTable(SEED_PRICING_TABLE, structuredClone(SEED_PRICING_TABLE)).isEmpty).toBe(true);
  });
});
