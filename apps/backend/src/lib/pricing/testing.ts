// Test helpers: an in-memory store with the seed pricing table and a few wards active.
import { SEED_PRICING_TABLE } from "./seed-defaults";
import { createMemoryStore } from "./store";
import type { PricingTablePayload, Ward } from "./types";

export const TEST_WARDS = {
  baDinh: {
    code: "00004",
    name: "Phường Ba Đình",
    level: "Phường",
    provinceCode: "01",
    provinceName: "Thành phố Hà Nội",
    region: "NOI_THANH",
  },
  socSon: {
    code: "00169",
    name: "Xã Sóc Sơn",
    level: "Xã",
    provinceCode: "01",
    provinceName: "Thành phố Hà Nội",
    region: "NGOAI_THANH",
  },
  servedProvince: {
    code: "26734",
    name: "Phường Vũng Tàu",
    level: "Phường",
    provinceCode: "79",
    provinceName: "Thành phố Hồ Chí Minh",
    region: "TINH_PHUC_VU",
  },
  coTo: {
    code: "07192",
    name: "Đặc khu Cô Tô",
    level: "Đặc khu",
    provinceCode: "22",
    provinceName: "Tỉnh Quảng Ninh",
    region: "TINH_CON_LAI",
  },
} satisfies Record<string, Ward>;

const versionRow = (id: number, kind: string, payload: unknown) => ({
  id,
  kind,
  status: "active",
  payloadJson: JSON.stringify(payload),
  sourceFileKey: null,
  sourceFileName: null,
  uploadedBy: "seed",
  uploadedAt: new Date("2026-11-20T00:00:00Z"),
  reviewedBy: "seed",
  reviewedAt: new Date("2026-11-20T00:00:00Z"),
  reviewNote: null,
  restoredFromVersionId: null,
});

export function createSeededPricingStore(pricing: PricingTablePayload = SEED_PRICING_TABLE) {
  return createMemoryStore([
    versionRow(1, "pricing_table", pricing),
    versionRow(2, "ward_zoning", { wards: Object.values(TEST_WARDS) }),
  ]);
}
