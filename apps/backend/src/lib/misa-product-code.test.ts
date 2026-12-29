import { describe, expect, it } from "vite-plus/test";
import { misaProductCode, readProductCodeRule } from "./misa-product-code";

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

  it.each([
    [0, "KYNC100_PT"],
    [10_000, "KYNC100_PT"], // 7.000
    [135_000, "KYNC100_PT"], // 94.500 rounds to 90
    [150_000, "KYNC110_PT"], // 105.000
    [7_128_000, "KYNC4990_PT"], // 4.989.600
    [7_150_000, "KYNC5000_PT"], // 5.005.000 rounds to 5010
    [20_000_000, "KYNC5000_PT"],
  ])("keeps the code of %i ₫ within 100 and 5000", (price, code) => {
    expect(misaProductCode(price, null)).toBe(code);
  });

  it("uses the configured percent", () => {
    expect(misaProductCode(500_000, "8%", { costPercent: 80, min: 100, max: 5000 })).toBe(
      "KYNC430_PT",
    ); // 540.000 → 432.000
  });

  it("uses the configured lowest and highest code", () => {
    const rule = { costPercent: 70, min: 150, max: 2000 };
    expect(misaProductCode(150_000, null, rule)).toBe("KYNC150_PT"); // 105.000
    expect(misaProductCode(528_000, null, rule)).toBe("KYNC370_PT");
    expect(misaProductCode(4_000_000, null, rule)).toBe("KYNC2000_PT"); // 2.800.000
  });
});

describe("readProductCodeRule", () => {
  it("defaults to 70% and codes 100 to 5000 when unset or blank", () => {
    const defaults = { costPercent: 70, min: 100, max: 5000 };
    expect(readProductCodeRule({})).toEqual(defaults);
    expect(
      readProductCodeRule({
        MISA_PRODUCT_COST_PERCENT: " ",
        MISA_PRODUCT_CODE_MIN: "",
        MISA_PRODUCT_CODE_MAX: "",
      }),
    ).toEqual(defaults);
  });

  it("reads the configured values", () => {
    expect(
      readProductCodeRule({
        MISA_PRODUCT_COST_PERCENT: "80",
        MISA_PRODUCT_CODE_MIN: "150",
        MISA_PRODUCT_CODE_MAX: "2000",
      }),
    ).toEqual({ costPercent: 80, min: 150, max: 2000 });
  });

  it.each(["0", "101", "0.7", "70%", "abc"])("rejects the percent %s", (value) => {
    expect(() => readProductCodeRule({ MISA_PRODUCT_COST_PERCENT: value })).toThrow(
      "MISA_PRODUCT_COST_PERCENT",
    );
  });

  it.each(["0", "105", "-100", "5.000", "abc"])("rejects the code limit %s", (value) => {
    expect(() => readProductCodeRule({ MISA_PRODUCT_CODE_MIN: value })).toThrow(
      "MISA_PRODUCT_CODE_MIN",
    );
    expect(() => readProductCodeRule({ MISA_PRODUCT_CODE_MAX: value })).toThrow(
      "MISA_PRODUCT_CODE_MAX",
    );
  });

  it("rejects a lowest code above the highest", () => {
    expect(() =>
      readProductCodeRule({ MISA_PRODUCT_CODE_MIN: "3000", MISA_PRODUCT_CODE_MAX: "2000" }),
    ).toThrow("không được lớn hơn");
  });
});
