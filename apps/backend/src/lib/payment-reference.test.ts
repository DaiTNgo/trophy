import { describe, expect, it } from "vite-plus/test";
import { fromOrderReference, toOrderReference } from "./payment-reference";

describe("order reference shared by Jetpay and MISA", () => {
  it("prefixes the order number with DPT", () => {
    expect(toOrderReference(123)).toBe("DPT123");
    expect(toOrderReference("45")).toBe("DPT45");
  });

  it("reads the order number back from a DPT reference", () => {
    expect(fromOrderReference("DPT123")).toBe("123");
    expect(fromOrderReference(" dpt-123 ")).toBe("123");
  });

  it("still reads references issued with the earlier PT prefix and bare numbers", () => {
    expect(fromOrderReference("PT77")).toBe("77");
    expect(fromOrderReference("88")).toBe("88");
  });
});
