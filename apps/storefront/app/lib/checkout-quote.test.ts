import { describe, expect, it } from "vite-plus/test";
import { nearestAvailableOption } from "./checkout-quote";
import { formatDisplayPrice } from "./utils";

const option = (key: string, daysMin: number, daysMax: number | null) => ({
  key,
  daysMin,
  daysMax,
  totalAmount: 1_000_000,
});

describe("production time reset on band change", () => {
  it("moves 3–5 days to 4–7 days when the cart enters the 26–50 band", () => {
    const options = [option("1-3", 1, 3), option("4-7", 4, 7), option("8-inf", 8, null)];
    expect(nearestAvailableOption(options, 3)?.key).toBe("4-7");
  });

  it("picks the nearest remaining option when the fastest one is not offered", () => {
    const options = [option("3-5", 3, 5), option("6-inf", 6, null)];
    expect(nearestAvailableOption(options, 1)?.key).toBe("3-5");
  });

  it("returns null when no option is offered", () => {
    expect(nearestAvailableOption([], 1)).toBeNull();
  });
});

describe("display price", () => {
  it("shows the contact label for a non-purchasable variant even with a display price", () => {
    expect(formatDisplayPrice(300_000, false, "Liên Hệ")).toBe("Liên Hệ");
  });

  it("shows no price (and no Liên hệ) for a purchasable variant without display price", () => {
    expect(formatDisplayPrice(null, true, "Liên Hệ")).toBe("");
  });

  it("shows the display price for a purchasable variant", () => {
    expect(formatDisplayPrice(300_000, true, "Liên Hệ")).toMatch(/300\.000/);
  });
});
