import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { clearActiveConfigCache, loadActivePricingConfig } from "./active-config";
import { SEED_PRICING_TABLE } from "./seed-defaults";
import { createMemoryStore } from "./store";
import type { WardZoningPayload } from "./types";

const ZONING: WardZoningPayload = {
  wards: [
    { code: "00008", name: "Phường Ngọc Hà", level: "Phường", provinceCode: "01", provinceName: "Thành phố Hà Nội", region: "NOI_THANH" },
    { code: "00004", name: "Phường Ba Đình", level: "Phường", provinceCode: "01", provinceName: "Thành phố Hà Nội", region: "NOI_THANH" },
    { code: "07192", name: "Đặc khu Cô Tô", level: "Đặc khu", provinceCode: "22", provinceName: "Tỉnh Quảng Ninh", region: "TINH_CON_LAI" },
  ],
};

const version = (id: number, kind: string, status: string, payload: unknown) => ({
  id,
  kind,
  status,
  payloadJson: JSON.stringify(payload),
  sourceFileKey: null,
  sourceFileName: null,
  uploadedBy: "boss",
  uploadedAt: new Date("2026-11-20T00:00:00Z"),
  reviewedBy: null,
  reviewedAt: null,
  reviewNote: null,
  restoredFromVersionId: null,
});

describe("active pricing config loader", () => {
  beforeEach(() => clearActiveConfigCache());

  it("returns nulls when nothing is active", async () => {
    expect(await loadActivePricingConfig(createMemoryStore())).toEqual({ pricing: null, zoning: null });
  });

  it("indexes the active zoning by ward code, province list and wards per province", async () => {
    const store = createMemoryStore([version(1, "pricing_table", "active", SEED_PRICING_TABLE), version(2, "ward_zoning", "active", ZONING)]);
    const config = await loadActivePricingConfig(store);
    expect(config.pricing).toEqual({ versionId: 1, payload: SEED_PRICING_TABLE });
    expect(config.zoning?.index.byCode.get("07192")?.region).toBe("TINH_CON_LAI");
    expect(config.zoning?.index.provinces).toEqual([
      { code: "01", name: "Thành phố Hà Nội" },
      { code: "22", name: "Tỉnh Quảng Ninh" },
    ]);
    expect(config.zoning?.index.wardsByProvince.get("01")).toEqual([
      { code: "00004", name: "Phường Ba Đình" },
      { code: "00008", name: "Phường Ngọc Hà" },
    ]);
  });

  it("reads each version payload once and picks up a newly activated version", async () => {
    const store = createMemoryStore([version(2, "ward_zoning", "active", ZONING)]);
    const findById = vi.spyOn(store, "findById");
    await loadActivePricingConfig(store);
    await loadActivePricingConfig(store);
    expect(findById).toHaveBeenCalledTimes(1);

    await store.update(2, { status: "superseded" });
    await store.insert({ ...version(3, "ward_zoning", "active", { wards: [ZONING.wards[0]] }), id: undefined });
    const config = await loadActivePricingConfig(store);
    expect(config.zoning?.versionId).toBe(3);
    expect(config.zoning?.payload.wards).toHaveLength(1);
  });
});
