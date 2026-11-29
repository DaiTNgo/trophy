import { describe, expect, it, vi } from "vite-plus/test";
import { processBankhubWebhookMessage } from "./bankhub-payments";

const record = (transId: string) => ({ orderId: "123", amount: 1000, transId });

/** Fake db whose only query is the "transIds already stored for this msgId" lookup. */
function dbWithStored(storedTransIds: string[]) {
  const db: any = {
    transaction: async (fn: (tx: any) => Promise<unknown>) => fn(db),
    select: vi.fn(() => ({ from: () => ({ where: async () => storedTransIds.map((transId) => ({ transId })) }) })),
    insert: vi.fn(),
  };
  return db;
}

describe("BankHub webhook msgId replay guard", () => {
  it("rejects a msgId that was recorded with different transIds and writes nothing", async () => {
    const db = dbWithStored(["JP1"]);

    const result = await processBankhubWebhookMessage(db, [record("JP1"), record("FORGED")], "M1");

    expect(result).toEqual({ ok: false, reason: "msg_id_reused" });
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("rejects a msgId redelivered with only part of the recorded transIds", async () => {
    const result = await processBankhubWebhookMessage(dbWithStored(["JP1", "JP2"]), [record("JP1")], "M1");

    expect(result).toEqual({ ok: false, reason: "msg_id_reused" });
  });

  it("accepts a first delivery of a msgId with no stored transactions", async () => {
    const result = await processBankhubWebhookMessage(dbWithStored([]), [], "M1");

    expect(result).toEqual({ ok: true, records: [], creditedOrderIds: [] });
  });
});
