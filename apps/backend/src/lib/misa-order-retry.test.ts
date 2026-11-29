import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("../db/client", () => ({ getDb: vi.fn() }));
vi.mock("./misa", () => ({ isMisaConfigured: vi.fn(), syncMisaOrder: vi.fn() }));

import { getDb } from "../db/client";
import { isMisaConfigured, syncMisaOrder } from "./misa";
import { processMisaOrderRetries } from "./misa-order-retry";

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
    returning: vi.fn(async () => (claimedAttempts === null ? [] : [{ id: 7, attempts: claimedAttempts }])),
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
