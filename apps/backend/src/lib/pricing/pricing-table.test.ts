import { describe, expect, it } from "vite-plus/test";
import { parsePercentCell } from "./coefficient";
import { parsePricingTable } from "./pricing-table";
import { SEED_PRICING_TABLE } from "./seed-defaults";
import { readColumnCode, type CellValue, type SheetGrid } from "./sheet-grid";
import type { PricingTablePayload } from "./types";

const REGION_HEADERS: Record<string, string> = {
  NOI_THANH: "Hệ số nhân với nội thành HN và HCM (%) [REGION_NOI_THANH]",
  NGOAI_THANH: "Hệ số nhân với ngoại thành HN và HCM (%) [REGION_NGOAI_THANH]",
  TINH_PHUC_VU: "Hệ số đi tỉnh (%) [REGION_TINH_PHUC_VU]",
  TINH_CON_LAI: "Hệ số đi tỉnh còn lại (%) [REGION_TINH_CON_LAI]",
};

/** Builds the sheet an operator would see: season cell on row 1, header on row 3, data below. */
function pricingSheet(
  payload: PricingTablePayload = SEED_PRICING_TABLE,
  options: { headers?: string[]; order?: number[]; season?: CellValue | "omit" } = {},
): SheetGrid {
  const headers = options.headers ?? [
    "Số lượng từ [QTY_MIN]",
    "Số lượng đến [QTY_MAX]",
    "Từ ngày [DAYS_MIN]",
    "Đến ngày [DAYS_MAX]",
    ...payload.regions.map((region) => REGION_HEADERS[region] ?? `[REGION_${region}]`),
  ];
  const data: CellValue[][] = payload.rows.map((row) => [
    row.qtyMin,
    row.qtyMax,
    row.daysMin,
    row.daysMax,
    ...payload.regions.map((region) => row.coefficients[region]! / 100),
  ]);
  const order = options.order ?? headers.map((_, index) => index);
  const reorder = (cells: CellValue[]) => order.map((index) => cells[index] ?? null);
  const seasonRow: CellValue[] =
    options.season === "omit"
      ? []
      : ["Hệ số mùa vụ (%) [SEASON_FACTOR]", "season" in options ? options.season! : payload.seasonFactorBps / 100];
  return {
    name: "Bảng giá",
    rows: [seasonRow, [], reorder(headers), ...data.map(reorder)],
  };
}

const errorCodes = (result: ReturnType<typeof parsePricingTable>) => (result.ok ? [] : result.errors.map((error) => error.code));

describe("column codes", () => {
  it("reads the code at the end of a labelled header cell", () => {
    expect(readColumnCode("Hệ số nhân với nội thành HN và HCM (%) [REGION_NOI_THANH]")).toBe("REGION_NOI_THANH");
  });

  it("reads a header cell that contains only the code", () => {
    expect(readColumnCode("[QTY_MIN]")).toBe("QTY_MIN");
  });

  it("joins header labels that Excel wrapped onto several lines", () => {
    expect(readColumnCode("Số lượng\nđến\n[QTY_MAX]  ")).toBe("QTY_MAX");
  });

  it("ignores text without a trailing code", () => {
    expect(readColumnCode("Khoảng số lượng")).toBeNull();
    expect(readColumnCode("[qty_min]")).toBeNull();
  });
});

describe("seed pricing table", () => {
  it("parses to 4 quantity bands, 3 day ranges per band, 4 regions and season factor 100%", () => {
    const result = parsePricingTable([pricingSheet()]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.payload).toEqual(SEED_PRICING_TABLE);
    const bands = new Set(result.payload.rows.map((row) => `${row.qtyMin}-${row.qtyMax}`));
    expect([...bands]).toEqual(["1-10", "11-25", "26-50", "51-100"]);
    expect(result.payload.regions).toEqual(["NOI_THANH", "NGOAI_THANH", "TINH_PHUC_VU", "TINH_CON_LAI"]);
    expect(result.payload.seasonFactorBps).toBe(10000);
  });

  it("parses the same data when DAYS_MIN is moved before QTY_MIN", () => {
    const original = parsePricingTable([pricingSheet()]);
    const reordered = parsePricingTable([pricingSheet(SEED_PRICING_TABLE, { order: [2, 0, 1, 3, 4, 5, 6, 7] })]);
    expect(reordered).toEqual(original);
  });

  it("skips an instructions sheet placed before the data sheet", () => {
    const instructions: SheetGrid = { name: "Hướng dẫn", rows: [["Hướng dẫn cập nhật Bảng giá"]] };
    expect(parsePricingTable([instructions, pricingSheet()]).ok).toBe(true);
  });
});

describe("header validation", () => {
  it("rejects a file without a required code and names the code", () => {
    const headers = ["[QTY_MIN]", "[QTY_MAX]", "[DAYS_MIN]", "Đến ngày", "[REGION_NOI_THANH]"];
    const result = parsePricingTable([pricingSheet(SEED_PRICING_TABLE, { headers })]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toContainEqual(expect.objectContaining({ code: "column_missing", column: "DAYS_MAX" }));
    expect(result.errors[0]!.message).toContain("[DAYS_MAX]");
  });

  it("rejects a code that appears in two header cells", () => {
    const headers = ["[QTY_MIN]", "[QTY_MAX]", "[DAYS_MIN]", "[DAYS_MAX]", "[REGION_NOI_THANH]", "Copy [REGION_NOI_THANH]", "[REGION_TINH_PHUC_VU]", "[REGION_TINH_CON_LAI]"];
    const result = parsePricingTable([pricingSheet(SEED_PRICING_TABLE, { headers })]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toContainEqual(expect.objectContaining({ code: "column_duplicate", column: "REGION_NOI_THANH" }));
  });

  it("rejects an unknown code", () => {
    const headers = ["[QTY_MIN]", "[QTY_MAX]", "[DAYS_MIN]", "[DAYS_MAX]", "[REGION_NOI_THANH]", "[PRICE]"];
    const result = parsePricingTable([pricingSheet(SEED_PRICING_TABLE, { headers })]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toContainEqual(expect.objectContaining({ code: "column_unknown", column: "PRICE" }));
  });

  it("rejects a file without the season factor cell", () => {
    expect(errorCodes(parsePricingTable([pricingSheet(SEED_PRICING_TABLE, { season: "omit" })]))).toEqual([
      "season_factor_missing",
    ]);
  });

  it("rejects an empty season factor value", () => {
    expect(errorCodes(parsePricingTable([pricingSheet(SEED_PRICING_TABLE, { season: null })]))).toEqual([
      "season_factor_missing",
    ]);
  });
});

describe("coefficient cells", () => {
  it("stores 207.5 as 20750 basis points", () => {
    expect(parsePercentCell(207.5)).toEqual({ ok: true, bps: 20750 });
  });

  it("stores 210 as 21000 and 0 (not served) as 0", () => {
    expect(parsePercentCell(210)).toEqual({ ok: true, bps: 21000 });
    expect(parsePercentCell(0)).toEqual({ ok: true, bps: 0 });
  });

  it("rejects the old ratio style 2.1 and suggests 210", () => {
    const result = parsePercentCell(2.1);
    expect(result).toMatchObject({ ok: false, code: "coefficient_suspicious_ratio" });
    expect(result.ok ? "" : result.message).toContain("210");
  });

  it("rejects the text '210%'", () => {
    expect(parsePercentCell("210%")).toMatchObject({ ok: false, code: "coefficient_not_number" });
  });

  it("rejects negative values and more than 2 decimals", () => {
    expect(parsePercentCell(-10)).toMatchObject({ ok: false, code: "coefficient_negative" });
    expect(parsePercentCell(210.125)).toMatchObject({ ok: false, code: "coefficient_precision" });
  });

  it("reports the row and column of a bad coefficient in the table", () => {
    const sheet = pricingSheet();
    sheet.rows[4]![4] = "210%"; // Excel row 5, REGION_NOI_THANH
    const result = parsePricingTable([sheet]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toEqual([
      expect.objectContaining({ sheet: "Bảng giá", row: 5, column: "REGION_NOI_THANH", code: "coefficient_not_number" }),
    ]);
  });
});

describe("range validation", () => {
  const withRows = (mutate: (rows: PricingTablePayload["rows"]) => PricingTablePayload["rows"]) =>
    parsePricingTable([pricingSheet({ ...SEED_PRICING_TABLE, rows: mutate(structuredClone(SEED_PRICING_TABLE.rows)) })]);

  it("rejects a gap between bands 1–10 and 12–25 with the rows referenced", () => {
    const result = withRows((rows) => rows.map((row) => (row.qtyMin === 11 ? { ...row, qtyMin: 12 } : row)));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const gap = result.errors.find((error) => error.code === "qty_band_gap");
    expect(gap?.message).toContain("1–10 (dòng 4)");
    expect(gap?.message).toContain("12–25 (dòng 7)");
  });

  it("rejects overlapping day ranges 1–3 and 3–5", () => {
    const result = withRows((rows) =>
      rows.map((row) => (row.qtyMin === 1 && row.daysMin === 1 ? { ...row, daysMax: 3 } : row)),
    );
    expect(errorCodes(result)).toContain("days_range_overlap");
  });

  it("rejects a bounded last day range with days_range_not_open_ended", () => {
    const result = withRows((rows) =>
      rows.map((row) => (row.qtyMin === 1 && row.daysMin === 6 ? { ...row, daysMax: 10 } : row)),
    );
    expect(errorCodes(result)).toEqual(["days_range_not_open_ended"]);
  });

  it("rejects bands that do not start at 1", () => {
    const result = withRows((rows) => rows.filter((row) => row.qtyMin !== 1));
    expect(errorCodes(result)).toContain("qty_band_not_starting_at_1");
  });

  it("accepts an unbounded last quantity band", () => {
    const result = withRows((rows) => rows.map((row) => (row.qtyMin === 51 ? { ...row, qtyMax: null } : row)));
    expect(result.ok).toBe(true);
  });

  it("lists every error instead of stopping at the first", () => {
    const sheet = pricingSheet();
    sheet.rows[4]![4] = "210%";
    sheet.rows[8]![5] = 2.1;
    const result = parsePricingTable([sheet]);
    expect(errorCodes(result)).toEqual(["coefficient_not_number", "coefficient_suspicious_ratio"]);
  });
});
