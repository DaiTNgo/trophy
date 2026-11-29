import { describe, expect, it } from "vite-plus/test";
import { computeQuote, computeUnitPrice, computeVat } from "./quote";
import { SEED_PRICING_TABLE } from "./seed-defaults";
import type { Ward } from "./types";

const HA_NOI_INNER: Ward = {
  code: "00004",
  name: "Phường Ba Đình",
  level: "Phường",
  provinceCode: "01",
  provinceName: "Thành phố Hà Nội",
  region: "NOI_THANH",
};
const SERVED_PROVINCE: Ward = { ...HA_NOI_INNER, code: "25000", name: "Xã A", region: "TINH_PHUC_VU" };
const UNSERVED_PROVINCE: Ward = { ...HA_NOI_INNER, code: "07192", name: "Đặc khu Cô Tô", region: "TINH_CON_LAI" };

const line = (variantId: number, quantity: number, referencePriceAmount: number | null = 200_000, vatRate: string | null = null) => ({
  variantId,
  quantity,
  referencePriceAmount,
  vatRate,
});

describe("price formula", () => {
  it("prices 5 units at 200.000 ₫, NOI_THANH, 1–2 days, coefficient 210% as 420.000 ₫ each, 2.100.000 ₫ line", () => {
    const outcome = computeQuote({ pricing: SEED_PRICING_TABLE, ward: HA_NOI_INNER, lines: [line(1, 5)], daysOptionKey: "1-2" });
    expect(outcome.ok && outcome.quote.status === "ok" && outcome.quote.selection).toMatchObject({
      coefficientBps: 21000,
      lines: [{ unitPriceAmount: 420_000, lineSubtotalAmount: 2_100_000, vatAmount: 0 }],
      subtotalAmount: 2_100_000,
      totalAmount: 2_100_000,
    });
  });

  it("rounds 123.456 ₫ × 207% (255.553,92 ₫) to 256.000 ₫", () => {
    expect(computeUnitPrice(123_456, 20_700, 10_000)).toBe(256_000);
  });

  it("rounds half up to the nearest 1.000 ₫", () => {
    expect(computeUnitPrice(1_500, 10_000, 10_000)).toBe(2_000);
    expect(computeUnitPrice(1_499, 10_000, 10_000)).toBe(1_000);
  });

  it("avoids float drift: 200.000 ₫ × 110% is exactly 220.000 ₫", () => {
    expect(computeUnitPrice(200_000, 11_000, 10_000)).toBe(220_000);
  });

  it("applies the season factor", () => {
    expect(computeUnitPrice(200_000, 21_000, 12_000)).toBe(504_000);
  });
});

describe("VAT", () => {
  it("computes 8% VAT of 420.000 ₫ as 33.600 ₫ (line contributes 453.600 ₫)", () => {
    expect(computeVat(420_000, "8%")).toBe(33_600);
    const outcome = computeQuote({ pricing: SEED_PRICING_TABLE, ward: HA_NOI_INNER, lines: [line(1, 1, 200_000, "8%")], daysOptionKey: "1-2" });
    expect(outcome.ok && outcome.quote.status === "ok" && outcome.quote.selection).toMatchObject({
      subtotalAmount: 420_000,
      vatAmount: 33_600,
      totalAmount: 453_600,
    });
  });

  it("charges no VAT for 0%, KCT and unset rates", () => {
    expect(computeVat(420_000, "0%")).toBe(0);
    expect(computeVat(420_000, "KCT")).toBe(0);
    expect(computeVat(420_000, null)).toBe(0);
  });
});

describe("quantity band", () => {
  it("uses the 11–25 band for 5 trophies A and 8 medals B, each with its own reference price", () => {
    const outcome = computeQuote({
      pricing: SEED_PRICING_TABLE,
      ward: HA_NOI_INNER,
      lines: [line(1, 5, 200_000), line(2, 8, 100_000)],
      daysOptionKey: "3-5",
    });
    expect(outcome.ok && outcome.quote.status === "ok").toBe(true);
    if (!outcome.ok || outcome.quote.status !== "ok") return;
    expect(outcome.quote.quantityBand).toEqual({ min: 11, max: 25 });
    expect(outcome.quote.selection?.lines.map((quoted) => quoted.unitPriceAmount)).toEqual([340_000, 170_000]);
  });

  it("returns contact_required / quantity_exceeds_limit for 101 units", () => {
    const outcome = computeQuote({ pricing: SEED_PRICING_TABLE, ward: HA_NOI_INNER, lines: [line(1, 101)] });
    expect(outcome).toMatchObject({ ok: true, quote: { status: "contact_required", reason: "quantity_exceeds_limit" } });
  });

  it("prices exactly 100 units in the 51–100 band", () => {
    const outcome = computeQuote({ pricing: SEED_PRICING_TABLE, ward: HA_NOI_INNER, lines: [line(1, 100)] });
    expect(outcome).toMatchObject({ ok: true, quote: { status: "ok", quantityBand: { min: 51, max: 100 } } });
  });
});

describe("day range options", () => {
  it("returns 200% for a Hà Nội inner ward with 5 items and 3–5 days (seed scenario)", () => {
    const outcome = computeQuote({ pricing: SEED_PRICING_TABLE, ward: HA_NOI_INNER, lines: [line(1, 5)], daysOptionKey: "3-5" });
    expect(outcome.ok && outcome.quote.status === "ok" && outcome.quote.selection?.coefficientBps).toBe(20000);
  });

  it("marks 1-2 unavailable and 3-5, 6-inf available for 5 units to TINH_PHUC_VU", () => {
    const outcome = computeQuote({ pricing: SEED_PRICING_TABLE, ward: SERVED_PROVINCE, lines: [line(1, 5)] });
    expect(outcome.ok && outcome.quote.daysOptions).toEqual([
      { key: "1-2", daysMin: 1, daysMax: 2, available: false, totalAmount: null },
      { key: "3-5", daysMin: 3, daysMax: 5, available: true, totalAmount: 2_500_000 },
      { key: "6-inf", daysMin: 6, daysMax: null, available: true, totalAmount: 2_000_000 },
    ]);
  });

  it("returns no selection when no day option is requested", () => {
    const outcome = computeQuote({ pricing: SEED_PRICING_TABLE, ward: HA_NOI_INNER, lines: [line(1, 5)] });
    expect(outcome.ok && outcome.quote.status === "ok" && outcome.quote.selection).toBeNull();
  });

  it("rejects an unavailable day option with days_option_unavailable", () => {
    const outcome = computeQuote({ pricing: SEED_PRICING_TABLE, ward: SERVED_PROVINCE, lines: [line(1, 5)], daysOptionKey: "1-2" });
    expect(outcome).toMatchObject({ ok: false, error: { code: "days_option_unavailable" } });
  });

  it("rejects a day option key that is not in the current band", () => {
    const outcome = computeQuote({ pricing: SEED_PRICING_TABLE, ward: HA_NOI_INNER, lines: [line(1, 30)], daysOptionKey: "3-5" });
    expect(outcome).toMatchObject({ ok: false, error: { code: "days_option_unavailable" } });
  });
});

describe("outcomes", () => {
  it("returns contact_required / region_not_served when every option of the band is 0 for TINH_CON_LAI", () => {
    const outcome = computeQuote({ pricing: SEED_PRICING_TABLE, ward: UNSERVED_PROVINCE, lines: [line(1, 5)] });
    expect(outcome).toMatchObject({ ok: true, quote: { status: "contact_required", reason: "region_not_served" } });
  });

  it("rejects an unknown ward with ward_unknown", () => {
    expect(computeQuote({ pricing: SEED_PRICING_TABLE, ward: null, lines: [line(1, 5)] })).toMatchObject({
      ok: false,
      error: { code: "ward_unknown" },
    });
  });

  it("rejects a variant without reference price with variant_unpurchasable", () => {
    expect(
      computeQuote({ pricing: SEED_PRICING_TABLE, ward: HA_NOI_INNER, lines: [line(1, 5), line(2, 1, null)] }),
    ).toMatchObject({ ok: false, error: { code: "variant_unpurchasable", variantIds: [2] } });
  });
});
