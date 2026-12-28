import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("../db/client", () => ({ getDb: vi.fn() }));
vi.mock("./misa", () => ({ isMisaConfigured: vi.fn(), syncMisaOrder: vi.fn() }));
vi.mock("./logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("./misa-payment-sync", () => ({ pushMisaPaymentsForOrders: vi.fn(async () => undefined) }));

import { getDb } from "../db/client";
import { logger } from "./logger";
import { isMisaConfigured, syncMisaOrder } from "./misa";
import { processMisaOrderRetries, runMisaOrderSync, syncQueuedMisaOrder } from "./misa-order-retry";
import { pushMisaPaymentsForOrders } from "./misa-payment-sync";

function createDb(candidates: Array<{ id: number }>, claimedAttempts: number | null = 2) {
  const updates: unknown[] = [];
  const selectChain: any = {
    from: vi.fn(() => selectChain),
    where: vi.fn(() => selectChain),
    limit: vi.fn(async () => candidates),
  };
  const updateChain: any = {
    set: vi.fn((set: unknown) => {
      updates.push(set);
      return updateChain;
    }),
    where: vi.fn(() => updateChain),
    returning: vi.fn(async () =>
      claimedAttempts === null ? [] : [{ id: 7, attempts: claimedAttempts }],
    ),
  };
  return { updates, select: vi.fn(() => selectChain), update: vi.fn(() => updateChain) };
}

describe("processMisaOrderRetries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isMisaConfigured).mockReturnValue(true);
  });

  it("marks a failed order synced after a successful retry", async () => {
    const db = createDb([{ id: 7 }]);
    vi.mocked(getDb).mockReturnValue(db as never);
    vi.mocked(syncMisaOrder).mockResolvedValue({ saleOrderId: "55", saleOrderNumber: "PT7" });

    await processMisaOrderRetries({} as never);

    expect(syncMisaOrder).toHaveBeenCalledWith(expect.anything(), 7);
    expect(db.updates).toContainEqual(
      expect.objectContaining({
        misaSyncStatus: "synced",
        misaSaleOrderId: "55",
        misaSaleOrderNo: "PT7",
        misaAttemptCount: 3,
        misaNextAttemptAt: null,
      }),
    );
    // A payment received while the order was missing from MISA is reported right away.
    expect(pushMisaPaymentsForOrders).toHaveBeenCalledWith(expect.anything(), [7]);
  });

  it("schedules a later attempt and keeps the error when the retry fails again", async () => {
    const db = createDb([{ id: 7 }]);
    vi.mocked(getDb).mockReturnValue(db as never);
    vi.mocked(syncMisaOrder).mockRejectedValue(new Error("MISA down"));

    await processMisaOrderRetries({} as never);

    const failure = db.updates.find((u: any) => u.misaSyncStatus === "failed") as any;
    expect(failure).toMatchObject({ misaLastError: "MISA down", misaAttemptCount: 3 });
    expect(failure.misaNextAttemptAt.getTime()).toBeGreaterThan(Date.now());
  });

  it("skips an order another run has already claimed", async () => {
    const db = createDb([{ id: 7 }], null);
    vi.mocked(getDb).mockReturnValue(db as never);

    await processMisaOrderRetries({} as never);

    expect(syncMisaOrder).not.toHaveBeenCalled();
  });

  it("does nothing when MISA is not configured", async () => {
    vi.mocked(isMisaConfigured).mockReturnValue(false);
    await processMisaOrderRetries({} as never);
    expect(getDb).not.toHaveBeenCalled();
  });
});

describe("syncQueuedMisaOrder", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isMisaConfigured).mockReturnValue(true);
  });

  it("claims a just-created order and links its SaleOrder without scanning other orders", async () => {
    const db = createDb([], 0);
    vi.mocked(getDb).mockReturnValue(db as never);
    vi.mocked(syncMisaOrder).mockResolvedValue({ saleOrderId: "90", saleOrderNumber: "PT12" });

    await syncQueuedMisaOrder({} as never, 12);

    expect(db.select).not.toHaveBeenCalled();
    expect(syncMisaOrder).toHaveBeenCalledWith(expect.anything(), 12);
    expect(db.updates).toContainEqual(
      expect.objectContaining({
        misaSyncStatus: "synced",
        misaSaleOrderId: "90",
        misaAttemptCount: 1,
      }),
    );
  });

  it("leaves the order to the scheduled sweep when another run already claimed it", async () => {
    vi.mocked(getDb).mockReturnValue(createDb([], null) as never);

    await syncQueuedMisaOrder({} as never, 12);

    expect(syncMisaOrder).not.toHaveBeenCalled();
  });

  it("does nothing when MISA is not configured", async () => {
    vi.mocked(isMisaConfigured).mockReturnValue(false);
    await syncQueuedMisaOrder({} as never, 12);
    expect(getDb).not.toHaveBeenCalled();
  });
});

describe("runMisaOrderSync", () => {
  beforeEach(() => vi.clearAllMocks());

  it("records the failure with a retry time and reports it to the caller", async () => {
    const db = createDb([]);
    vi.mocked(getDb).mockReturnValue(db as never);
    vi.mocked(syncMisaOrder).mockRejectedValue(new Error("tax_code: invalid"));

    await expect(runMisaOrderSync({} as never, 5, 2)).resolves.toEqual({
      ok: false,
      message: "tax_code: invalid",
    });

    expect(db.updates).toContainEqual(
      expect.objectContaining({
        misaSyncStatus: "failed",
        misaLastError: "tax_code: invalid",
        misaAttemptCount: 2,
      }),
    );
    expect(pushMisaPaymentsForOrders).not.toHaveBeenCalled();
  });

  const env = { ADMIN_APP_ORIGIN: "https://admin.example.test" } as never;
  const run = async (attempts: number) => {
    vi.mocked(getDb).mockReturnValue(createDb([]) as never);
    await runMisaOrderSync(env, 5, attempts);
  };

  it("announces a new SaleOrder with a link to the order", async () => {
    vi.mocked(syncMisaOrder).mockResolvedValue({ saleOrderId: "90", saleOrderNumber: "DPT5" });
    await run(1);
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        alertKind: "success",
        saleOrderNumber: "DPT5",
        adminUrl: "https://admin.example.test/orders/5",
      }),
    );
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("announces a SaleOrder that staff must check as a warning", async () => {
    const warnings = ["SDT 0901234567 dang co 2 Customer"];
    vi.mocked(syncMisaOrder).mockResolvedValue({
      saleOrderId: "90",
      saleOrderNumber: "DPT5",
      warnings,
    });
    await run(1);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        alertKind: "warning",
        warnings: ["SDT [number] dang co 2 Customer"],
      }),
    );
    expect(logger.info).not.toHaveBeenCalled();
  });

  it("stays quiet when the order was already linked to that SaleOrder", async () => {
    vi.mocked(syncMisaOrder).mockResolvedValue({
      saleOrderId: "90",
      saleOrderNumber: "DPT5",
      alreadyLinked: true,
    });
    await run(2);
    expect(logger.info).not.toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("alerts on every failed attempt and says when automatic retries end", async () => {
    vi.mocked(syncMisaOrder).mockRejectedValue(new Error("MISA down"));
    await run(2);
    await run(10);
    const alerts = vi.mocked(logger.error).mock.calls.map(([fields]) => fields as any);
    expect(alerts.map((a) => a.alertKey)).toEqual([
      "misa.order.failed:5:2",
      "misa.order.failed:5:10",
    ]);
    expect(alerts[0].alertTitle).toContain("(lần 2/10). Tự gửi lại sau");
    expect(alerts[1].alertTitle).toContain("Đã hết lượt tự gửi lại");
  });
});
