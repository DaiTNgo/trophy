import type { PricingTablePayload, PricingTableRow } from "./types";

// Initial pricing table from docs/Tham số tính giá luồng bán hàng tự động.xlsx - Sheet2.csv.
// "Dưới 3 ngày" = 1–2, "3 đến 5 ngày" = 3–5, "Trên 5 ngày" = from 6; >100 units = contact.
export const SEED_REGIONS = ["NOI_THANH", "NGOAI_THANH", "TINH_PHUC_VU", "TINH_CON_LAI"] as const;

const row = (
  qtyMin: number,
  qtyMax: number | null,
  daysMin: number,
  daysMax: number | null,
  percents: [number, number, number, number],
): PricingTableRow => ({
  qtyMin,
  qtyMax,
  daysMin,
  daysMax,
  coefficients: Object.fromEntries(SEED_REGIONS.map((region, index) => [region, percents[index]! * 100])),
});

export const SEED_PRICING_TABLE: PricingTablePayload = {
  seasonFactorBps: 10_000,
  regions: [...SEED_REGIONS],
  rows: [
    row(1, 10, 1, 2, [210, 217, 0, 0]),
    row(1, 10, 3, 5, [200, 207, 250, 0]),
    row(1, 10, 6, null, [190, 197, 200, 0]),
    row(11, 25, 1, 2, [180, 187, 0, 0]),
    row(11, 25, 3, 5, [170, 177, 185, 0]),
    row(11, 25, 6, null, [160, 167, 165, 0]),
    row(26, 50, 1, 3, [150, 157, 165, 0]),
    row(26, 50, 4, 7, [140, 147, 155, 0]),
    row(26, 50, 8, null, [130, 137, 140, 0]),
    row(51, 100, 1, 3, [120, 127, 150, 0]),
    row(51, 100, 4, 7, [110, 117, 140, 0]),
    row(51, 100, 8, null, [100, 107, 130, 0]),
  ],
};
