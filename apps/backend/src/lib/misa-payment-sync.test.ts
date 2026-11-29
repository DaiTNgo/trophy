import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("../db/client", () => ({ getDb: vi.fn() }));
vi.mock("./misa", () => ({ isMisaConfigured: vi.fn(), updateMisaSaleOrderPayment: vi.fn() }));

import { getDb } from "../db/client";
import { isMisaConfigured, updateMisaSaleOrderPayment } from "./misa";
import { processMisaPaymentSyncs, pushMisaPaymentsForOrders } from "./misa-payment-sync";

const claim = { saleOrderId: "555", paidAmount: 907_200, totalAmount: 907_200, paidAt: new Date("2026-07-05"), attempts: 1 };

function createDb(claimed: typeof claim | null) {
  const updates: any[] = [];
  const selectChain: any = {
    from: vi.fn(() => selectChain),
    where: vi.fn(() => selectChain),
    limit: vi.fn(async () => [{ id: 7 }]),
  };
  const updateChain: any = {
    set: vi.fn((set: unknown) => {
      updates.push(set);
      return updateChain;
    }),
    where: vi.fn(() => updateChain),
    returning: vi.fn(async () => (claimed ? [claimed] : [])),
  };
  return { updates, select: vi.fn(() => selectChain), update: vi.fn(() => updateChain) };
}

describe("processMisaPaymentSyncs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isMisaConfigured).mockReturnValue(true);
  });

  it("reports the received amount to MISA and records what was reported", async () => {
    const db = createDb(claim);
    vi.mocked(getDb).mockReturnValue(db as never);
    vi.mocked(updateMisaSaleOrderPayment).mockResolvedValue({} as never);

    await processMisaPaymentSyncs({} as never);

    expect(updateMisaSaleOrderPayment).toHaveBeenCalledWith(expect.anything(), {
      saleOrderId: "555",
      paidAmount: 907_200,
      totalAmount: 907_200,
      paidAt: claim.paidAt,
    });
    expect(db.updates).toContainEqual(
      expect.objectContaining({ misaPaymentSyncedAmount: 907_200, misaPaymentLastError: null, misaPaymentNextAttemptAt: null }),
    );
  });

  it("keeps the amount unreported and backs off when MISA rejects the update", async () => {
    const db = createDb(claim);
    vi.mocked(getDb).mockReturnValue(db as never);
    vi.mocked(updateMisaSaleOrderPayment).mockRejectedValue(new Error("MISA down"));

    await processMisaPaymentSyncs({} as never);

    const failure = db.updates.find((u) => u.misaPaymentLastError) as any;
    expect(failure).toMatchObject({ misaPaymentLastError: "MISA down", misaPaymentAttemptCount: 2 });
    expect(failure.misaPaymentNextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    expect(db.updates.some((u) => "misaPaymentSyncedAmount" in u)).toBe(false);
  });

  it("skips an order another run already claimed", async () => {
    vi.mocked(getDb).mockReturnValue(createDb(null) as never);
    await processMisaPaymentSyncs({} as never);
    expect(updateMisaSaleOrderPayment).not.toHaveBeenCalled();
  });
});

describe("pushMisaPaymentsForOrders", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isMisaConfigured).mockReturnValue(true);
  });

  it("pushes only the orders it was given, without sweeping the backlog", async () => {
    const db = createDb(claim);
    vi.mocked(getDb).mockReturnValue(db as never);
    vi.mocked(updateMisaSaleOrderPayment).mockResolvedValue({} as never);

    await pushMisaPaymentsForOrders({} as never, [19, 19]);

    expect(db.select).not.toHaveBeenCalled();
    expect(db.update).toHaveBeenCalledTimes(2); // one claim + one success record, once for order 19
    expect(updateMisaSaleOrderPayment).toHaveBeenCalledTimes(1);
  });

  it("does nothing when no order was credited", async () => {
    const db = createDb(claim);
    vi.mocked(getDb).mockReturnValue(db as never);

    await pushMisaPaymentsForOrders({} as never, []);

    expect(db.update).not.toHaveBeenCalled();
    expect(updateMisaSaleOrderPayment).not.toHaveBeenCalled();
  });
});
