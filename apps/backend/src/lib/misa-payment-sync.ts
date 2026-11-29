import { and, eq, gt, isNotNull, isNull, lt, lte, or } from "drizzle-orm";
import { getDb } from "../db/client";
import { orders } from "../db/schema";
import { bankhubLogger } from "./bankhub";
import type { AppBindings } from "./env";
import { isMisaConfigured, updateMisaSaleOrderPayment } from "./misa";
import { OUTBOX_BATCH_SIZE, outboxRetryAt } from "./outbox-schedule";

export const MISA_PAYMENT_MAX_ATTEMPTS = 10;
const CLAIM_LEASE_MS = 5 * 60 * 1000;

/**
 * Reports received bank transfers to MISA for orders already synced there: any order whose
 * `paidAmount` exceeds what MISA was last told. Safe to call often (webhook, cron): claimed
 * rows are skipped by overlapping runs, and failures back off exponentially.
 */
export async function processMisaPaymentSyncs(env: AppBindings) {
  if (!isMisaConfigured(env)) return;
  const db = getDb(env);
  const due = and(
    eq(orders.misaSyncStatus, "synced"),
    isNotNull(orders.misaSaleOrderId),
    gt(orders.paidAmount, orders.misaPaymentSyncedAmount),
    lt(orders.misaPaymentAttemptCount, MISA_PAYMENT_MAX_ATTEMPTS),
    or(isNull(orders.misaPaymentNextAttemptAt), lte(orders.misaPaymentNextAttemptAt, new Date())),
  );
  const candidates = await db.select({ id: orders.id }).from(orders).where(due).limit(OUTBOX_BATCH_SIZE);

  for (const { id } of candidates) {
    const [claimed] = await db
      .update(orders)
      .set({ misaPaymentNextAttemptAt: new Date(Date.now() + CLAIM_LEASE_MS) })
      .where(and(eq(orders.id, id), due))
      .returning({
        saleOrderId: orders.misaSaleOrderId,
        paidAmount: orders.paidAmount,
        totalAmount: orders.totalAmount,
        paidAt: orders.paidAt,
        attempts: orders.misaPaymentAttemptCount,
      });
    if (!claimed?.saleOrderId) continue;

    try {
      await updateMisaSaleOrderPayment(env, {
        saleOrderId: claimed.saleOrderId,
        paidAmount: claimed.paidAmount,
        totalAmount: claimed.totalAmount,
        paidAt: claimed.paidAt,
      });
      await db
        .update(orders)
        .set({
          misaPaymentSyncedAmount: claimed.paidAmount,
          misaPaymentAttemptCount: 0,
          misaPaymentNextAttemptAt: null,
          misaPaymentLastError: null,
        })
        .where(eq(orders.id, id));
      bankhubLogger.info({ event: "misa.payment.synced", orderId: id, paidAmount: claimed.paidAmount });
    } catch (error) {
      const attempts = claimed.attempts + 1;
      const message = error instanceof Error ? error.message : "MISA payment synchronization failed";
      await db
        .update(orders)
        .set({
          misaPaymentAttemptCount: attempts,
          misaPaymentNextAttemptAt: new Date(outboxRetryAt(attempts)),
          misaPaymentLastError: message,
        })
        .where(eq(orders.id, id));
      bankhubLogger.error({ event: "misa.payment.failed", orderId: id, attempts, message });
    }
  }
}
