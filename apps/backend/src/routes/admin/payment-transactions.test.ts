import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("../../db/client", () => ({ getDb: vi.fn() }));
vi.mock("../../lib/bankhub-payments", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/bankhub-payments")>()),
  assignUnmatchedTransaction: vi.fn(),
  listUnmatchedPaymentTransactions: vi.fn(),
}));
vi.mock("../../lib/misa-payment-sync", () => ({
  processMisaPaymentSyncForOrder: vi.fn(),
  pushMisaPaymentsForOrders: vi.fn(),
}));

import { getDb } from "../../db/client";
import { assignUnmatchedTransaction, listUnmatchedPaymentTransactions } from "../../lib/bankhub-payments";
import { pushMisaPaymentsForOrders } from "../../lib/misa-payment-sync";
import { adminRoute } from "./index";

function createSessionDb() {
  const sessions: unknown[] = [];
  const chain: any = {
    from: () => chain,
    where: () => chain,
    innerJoin: () => chain,
    leftJoin: () => chain,
    limit: () => {
      const row = sessions.shift();
      return Promise.resolve(row ? [row] : []);
    },
  };
  return {
    sessions,
    select: vi.fn(() => chain),
  };
}

function queueAdminSession(sessions: unknown[]) {
  sessions.push({
    session: { id: "session-1", token: "token-1", userId: "user-1", expiresAt: new Date(Date.now() + 60_000) },
    user: { id: "user-1", name: "admin", username: "admin", email: "admin@trophy.local", role: "admin", banned: false },
  });
}

const auth = { Authorization: "Bearer token-1" };

function assignRequest(id: string, body: unknown) {
  return adminRoute.request(`/payment-transactions/${id}/assign`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }, {} as never);
}

describe("admin payment transactions routes", () => {
  let db: ReturnType<typeof createSessionDb>;

  beforeEach(() => {
    db = createSessionDb();
    vi.mocked(getDb).mockReturnValue(db as never);
    vi.mocked(assignUnmatchedTransaction).mockReset();
    vi.mocked(listUnmatchedPaymentTransactions).mockReset();
    vi.mocked(pushMisaPaymentsForOrders).mockReset();
  });

  it("rejects listing unmatched transfers without an admin session", async () => {
    const res = await adminRoute.request("/payment-transactions?matchStatus=unmatched", undefined, {} as never);

    expect(res.status).toBe(401);
    expect(listUnmatchedPaymentTransactions).not.toHaveBeenCalled();
  });

  it("lists unmatched transfers newest first with their bank details", async () => {
    queueAdminSession(db.sessions);
    vi.mocked(listUnmatchedPaymentTransactions).mockResolvedValue([
      {
        id: 42, transId: "JP42", bankTransId: "B42", orderRef: "PT9999", amount: 500000,
        description: "CK DON 1001", transTime: new Date("2026-11-29T02:00:00.000Z"),
        createdAt: new Date("2026-11-29T02:00:05.000Z"),
      },
      {
        id: 41, transId: "JP41", bankTransId: null, orderRef: "abc", amount: 200000,
        description: null, transTime: null, createdAt: new Date("2026-11-28T09:00:00.000Z"),
      },
    ] as never);

    const res = await adminRoute.request("/payment-transactions?matchStatus=unmatched", { headers: auth }, {} as never);

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      transactions: [
        {
          id: 42, transId: "JP42", bankTransId: "B42", orderRef: "PT9999", amount: 500000,
          description: "CK DON 1001", transTime: "2026-11-29T02:00:00.000Z", createdAt: "2026-11-29T02:00:05.000Z",
        },
        {
          id: 41, transId: "JP41", bankTransId: null, orderRef: "abc", amount: 200000,
          description: null, transTime: null, createdAt: "2026-11-28T09:00:00.000Z",
        },
      ],
    });
  });

  it("assigns an unmatched transfer, completes the payment and pushes only that order to MISA", async () => {
    queueAdminSession(db.sessions);
    vi.mocked(assignUnmatchedTransaction).mockResolvedValue({
      ok: true,
      order: { id: 77, orderNumber: "1001", paymentStatus: "paid", paidAmount: 500000, totalAmount: 500000 } as never,
    });

    const res = await assignRequest("42", { orderNumber: " 1001 " });

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      order: { orderNumber: "1001", paymentStatus: "paid", paidAmount: 500000, totalAmount: 500000 },
    });
    expect(assignUnmatchedTransaction).toHaveBeenCalledWith(db, 42, "1001");
    expect(pushMisaPaymentsForOrders).toHaveBeenCalledWith(expect.anything(), [77]);
  });

  it("keeps the assignment when the MISA push fails", async () => {
    queueAdminSession(db.sessions);
    vi.mocked(assignUnmatchedTransaction).mockResolvedValue({
      ok: true,
      order: { id: 77, orderNumber: "1001", paymentStatus: "paid", paidAmount: 500000, totalAmount: 500000 } as never,
    });
    vi.mocked(pushMisaPaymentsForOrders).mockRejectedValue(new Error("MISA down"));

    const res = await assignRequest("42", { orderNumber: "1001" });

    expect(res.status).toBe(200);
  });

  it("refuses to credit a transfer that is already assigned", async () => {
    queueAdminSession(db.sessions);
    vi.mocked(assignUnmatchedTransaction).mockResolvedValue({ ok: false, reason: "already_matched" });

    const res = await assignRequest("42", { orderNumber: "1001" });

    expect(res.status).toBe(409);
    expect(pushMisaPaymentsForOrders).not.toHaveBeenCalled();
  });

  it("reports an unknown order or transaction as not found", async () => {
    queueAdminSession(db.sessions);
    queueAdminSession(db.sessions);
    vi.mocked(assignUnmatchedTransaction)
      .mockResolvedValueOnce({ ok: false, reason: "order_not_found" })
      .mockResolvedValueOnce({ ok: false, reason: "transaction_not_found" });

    expect((await assignRequest("42", { orderNumber: "9999" })).status).toBe(404);
    expect((await assignRequest("777", { orderNumber: "1001" })).status).toBe(404);
  });

  it("rejects an empty order number or a non-numeric transaction id", async () => {
    queueAdminSession(db.sessions);
    queueAdminSession(db.sessions);

    expect((await assignRequest("42", { orderNumber: "  " })).status).toBe(400);
    expect((await assignRequest("abc", { orderNumber: "1001" })).status).toBe(400);
    expect(assignUnmatchedTransaction).not.toHaveBeenCalled();
  });
});
