import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  MISA_RATE_LIMITS,
  MisaRateLimitError,
  acquireMisaSlot,
  misaRateGroup,
  rateLimitedFetch,
  resetMisaRateLimits,
} from "./misa-rate-limit";

function fakeClock(start = 1_000_000) {
  let now = start;
  return {
    now: () => now,
    sleep: vi.fn(async (ms: number) => {
      now += ms;
    }),
    advance: (ms: number) => {
      now += ms;
    },
  };
}

beforeEach(() => {
  resetMisaRateLimits();
  vi.restoreAllMocks();
});

describe("misaRateGroup", () => {
  it("maps resource paths to MISA's limit groups", () => {
    expect(misaRateGroup("/Customers/code?code=KH-1")).toBe("customers");
    expect(misaRateGroup("/SaleOrders")).toBe("saleorders");
    expect(misaRateGroup("/Account")).toBe("account");
    expect(misaRateGroup("/Contacts?page=1")).toBe("contacts");
    expect(misaRateGroup("/Products/code?code=1")).toBe("products");
    expect(misaRateGroup("/Stocks")).toBe("stocks");
  });

  it("applies no limit to resources MISA does not cap", () => {
    expect(misaRateGroup("/Warehouses")).toBeNull();
  });
});

describe("acquireMisaSlot", () => {
  it("lets Account through 10 times in 60 seconds and makes the 11th wait for the first to leave", async () => {
    const clock = fakeClock();
    for (let i = 0; i < MISA_RATE_LIMITS.account; i += 1)
      await acquireMisaSlot("account", 70_000, clock);
    expect(clock.sleep).not.toHaveBeenCalled();

    await acquireMisaSlot("account", 70_000, clock);

    expect(clock.sleep).toHaveBeenCalledTimes(1);
    expect(clock.sleep.mock.calls[0]![0]).toBeGreaterThanOrEqual(60_000);
  });

  it("counts customers separately from account", async () => {
    const clock = fakeClock();
    for (let i = 0; i < 10; i += 1) await acquireMisaSlot("account", 70_000, clock);
    await acquireMisaSlot("customers", 70_000, clock);
    expect(clock.sleep).not.toHaveBeenCalled();
  });

  it("allows 200 customer calls in a window and waits on the 201st", async () => {
    const clock = fakeClock();
    for (let i = 0; i < 200; i += 1) await acquireMisaSlot("customers", 70_000, clock);
    expect(clock.sleep).not.toHaveBeenCalled();
    await acquireMisaSlot("customers", 70_000, clock);
    expect(clock.sleep).toHaveBeenCalledTimes(1);
  });

  it("frees slots once 60 seconds have passed", async () => {
    const clock = fakeClock();
    for (let i = 0; i < 10; i += 1) await acquireMisaSlot("account", 70_000, clock);
    clock.advance(60_001);

    await acquireMisaSlot("account", 70_000, clock);

    expect(clock.sleep).not.toHaveBeenCalled();
  });

  it("fails instead of waiting longer than the caller allows", async () => {
    const clock = fakeClock();
    for (let i = 0; i < 10; i += 1) await acquireMisaSlot("account", 10_000, clock);

    await expect(acquireMisaSlot("account", 10_000, clock)).rejects.toBeInstanceOf(
      MisaRateLimitError,
    );
    expect(clock.sleep).not.toHaveBeenCalled();
  });
});

describe("rateLimitedFetch", () => {
  it("takes a slot for every attempt and passes the request through", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
    const limited = rateLimitedFetch("account", 0);
    for (let i = 0; i < 10; i += 1) await limited("https://example.test/Account");

    await expect(limited("https://example.test/Account")).rejects.toBeInstanceOf(
      MisaRateLimitError,
    );
    expect(fetchMock).toHaveBeenCalledTimes(10);
  });

  it("does not limit resources outside MISA's groups", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
    const limited = rateLimitedFetch(null, 0);
    for (let i = 0; i < 300; i += 1) await limited("https://example.test/Warehouses");
    expect(fetchMock).toHaveBeenCalledTimes(300);
  });
});
