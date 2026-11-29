import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("../../db/client", () => ({ getDb: vi.fn(() => ({})) }));
vi.mock("../../lib/pricing/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/pricing/store")>()),
  getPricingConfigStore: vi.fn(),
}));
vi.mock("../../lib/pricing/variant-pricing", () => ({ loadVariantPricing: vi.fn() }));

import { clearActiveConfigCache } from "../../lib/pricing/active-config";
import { createMemoryStore, getPricingConfigStore } from "../../lib/pricing/store";
import { createSeededPricingStore } from "../../lib/pricing/testing";
import { loadVariantPricing } from "../../lib/pricing/variant-pricing";
import { storefrontCheckoutRoute } from "./checkout";

const quote = (body: unknown) =>
  storefrontCheckoutRoute.request("/quote", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

const trophyA = { productId: 1, variantId: 10, quantity: 5 };
const medalB = { productId: 2, variantId: 20, quantity: 8 };

describe("storefront checkout API", () => {
  beforeEach(() => {
    clearActiveConfigCache();
    vi.mocked(getPricingConfigStore).mockReturnValue(createSeededPricingStore());
    vi.mocked(loadVariantPricing).mockReset().mockResolvedValue([
      { variantId: 10, productId: 1, referencePriceAmount: 200_000, vatRate: "8%" },
      { variantId: 20, productId: 2, referencePriceAmount: 100_000, vatRate: null },
    ]);
  });

  it("lists provinces from the active ward zoning", async () => {
    const res = await storefrontCheckoutRoute.request("/provinces");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      provinces: [
        { code: "01", name: "Thành phố Hà Nội" },
        { code: "22", name: "Tỉnh Quảng Ninh" },
        { code: "79", name: "Thành phố Hồ Chí Minh" },
      ],
    });
  });

  it("lists the wards of a province without their region", async () => {
    const res = await storefrontCheckoutRoute.request("/provinces/01/wards");
    expect(await res.json()).toEqual({
      wards: [
        { code: "00004", name: "Phường Ba Đình" },
        { code: "00169", name: "Xã Sóc Sơn" },
      ],
    });
  });

  it("returns 404 province_unknown for an unknown province", async () => {
    const res = await storefrontCheckoutRoute.request("/provinces/99/wards");
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "province_unknown" });
  });

  it("returns 503 pricing_unavailable when no configuration is active", async () => {
    vi.mocked(getPricingConfigStore).mockReturnValue(createMemoryStore());
    expect((await storefrontCheckoutRoute.request("/provinces")).status).toBe(503);
    const res = await quote({ items: [trophyA], wardCode: "00004" });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: "pricing_unavailable" });
  });

  it("quotes 5 trophies A and 8 medals B in the 11–25 band with per-option totals", async () => {
    const res = await quote({ items: [trophyA, medalB], wardCode: "00004", daysOptionKey: "3-5" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.quote).toMatchObject({
      status: "ok",
      reason: null,
      ward: { code: "00004", name: "Phường Ba Đình", provinceName: "Thành phố Hà Nội" },
      totalQuantity: 13,
      quantityBand: { min: 11, max: 25 },
    });
    expect(body.quote.daysOptions.map((option: any) => option.key)).toEqual(["1-2", "3-5", "6-inf"]);
    // A: 5 × 340.000 = 1.700.000 + 8% 136.000; B: 8 × 170.000 = 1.360.000, no VAT
    expect(body.quote.selection).toMatchObject({
      daysOptionKey: "3-5",
      lines: [
        { variantId: 10, quantity: 5, unitPriceAmount: 340_000, lineSubtotalAmount: 1_700_000, vatRate: "8%", vatAmount: 136_000 },
        { variantId: 20, quantity: 8, unitPriceAmount: 170_000, lineSubtotalAmount: 1_360_000, vatRate: null, vatAmount: 0 },
      ],
      subtotalAmount: 3_060_000,
      vatAmount: 136_000,
      totalAmount: 3_196_000,
    });
  });

  it("never exposes coefficients, region codes, reference prices or version ids", async () => {
    const res = await quote({ items: [trophyA], wardCode: "00004", daysOptionKey: "1-2" });
    const text = await res.text();
    for (const leaked of ["coefficient", "Bps", "region", "NOI_THANH", "referencePrice", "VersionId", "season", "200000"]) {
      expect(text).not.toContain(leaked);
    }
  });

  it("returns contact_required / quantity_exceeds_limit for 101 units", async () => {
    const res = await quote({ items: [{ ...trophyA, quantity: 101 }], wardCode: "00004" });
    expect(((await res.json()) as any).quote).toMatchObject({
      status: "contact_required",
      reason: "quantity_exceeds_limit",
      selection: null,
    });
  });

  it("returns contact_required / region_not_served for Đặc khu Cô Tô", async () => {
    const res = await quote({ items: [trophyA], wardCode: "07192" });
    expect(((await res.json()) as any).quote).toMatchObject({ status: "contact_required", reason: "region_not_served" });
  });

  it("returns only selectable production times: 3-5 and 6-inf for 5 units to a served province", async () => {
    const res = await quote({ items: [trophyA], wardCode: "26734" });
    const options = ((await res.json()) as any).quote.daysOptions;
    // 5 × round1000(200.000 × 250%) = 2.500.000 + 8% VAT; 5 × 400.000 = 2.000.000 + 8% VAT
    expect(options).toEqual([
      { key: "3-5", daysMin: 3, daysMax: 5, totalAmount: 2_700_000 },
      { key: "6-inf", daysMin: 6, daysMax: null, totalAmount: 2_160_000 },
    ]);
  });

  it("returns 422 days_option_unavailable for an unavailable option", async () => {
    const res = await quote({ items: [trophyA], wardCode: "26734", daysOptionKey: "1-2" });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: "days_option_unavailable" });
  });

  it("returns 422 ward_unknown for a ward absent from the active zoning", async () => {
    const res = await quote({ items: [trophyA], wardCode: "99999" });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: "ward_unknown" });
  });

  it("returns 422 variant_unpurchasable for a variant without reference price", async () => {
    vi.mocked(loadVariantPricing).mockResolvedValue([{ variantId: 10, productId: 1, referencePriceAmount: null, vatRate: null }]);
    const res = await quote({ items: [trophyA], wardCode: "00004" });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: "variant_unpurchasable", variantIds: [10] });
  });

  it("returns 422 product_unavailable for a variant that is unpublished or belongs to another product", async () => {
    const res = await quote({ items: [{ ...trophyA, productId: 2 }], wardCode: "00004" });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: "product_unavailable", variantIds: [10] });
  });

  it("returns 400 for a malformed ward code", async () => {
    expect((await quote({ items: [trophyA], wardCode: "4" })).status).toBe(400);
  });
});
