import { describe, expect, it } from "vite-plus/test";
import { misaProductCode, readCostPercent } from "./misa-product-code";

describe("MISA product code from the sale price", () => {
  it.each([
    // 70% of the price → code
    [521_428, null, "KYNC360_PT"], // 364.999,6
    [521_429, null, "KYNC370_PT"], // 365.000,3
    [520_000, null, "KYNC360_PT"], // 364.000
    [528_000, null, "KYNC370_PT"], // 369.600
    [550_000, null, "KYNC390_PT"], // 385.000: exactly half goes up
    [2_257_000, null, "KYNC1580_PT"], // 1.579.900
  ])("turns %i ₫ without VAT into the nearest step of 10", (price, vatRate, code) => {
    expect(misaProductCode(price, vatRate)).toBe(code);
  });

  it("adds VAT to the price before taking 70%", () => {
    expect(misaProductCode(500_000, null)).toBe("KYNC350_PT");
    expect(misaProductCode(500_000, "8%")).toBe("KYNC380_PT"); // 540.000 → 378.000
    expect(misaProductCode(500_000, "10%")).toBe("KYNC390_PT"); // 550.000 → 385.000
    expect(misaProductCode(500_000, "KCT")).toBe("KYNC350_PT");
  });

  it("uses the configured percent", () => {
    expect(misaProductCode(500_000, "8%", 80)).toBe("KYNC430_PT"); // 540.000 → 432.000
  });
});

describe("readCostPercent", () => {
  it("defaults to 70 when unset or blank", () => {
    expect(readCostPercent(undefined)).toBe(70);
    expect(readCostPercent(" ")).toBe(70);
  });

  it("reads a whole percent", () => {
    expect(readCostPercent("80")).toBe(80);
  });

  it.each(["0", "101", "0.7", "70%", "abc"])("rejects %s", (value) => {
    expect(() => readCostPercent(value)).toThrow("MISA_PRODUCT_COST_PERCENT");
  });
});
