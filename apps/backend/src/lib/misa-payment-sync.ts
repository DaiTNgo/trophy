import { and, eq, gt, isNotNull, isNull, lt, lte, or, type SQL } from "drizzle-orm";
import { getDb } from "../db/client";
import { orders } from "../db/schema";
import { bankhubLogger } from "./bankhub";
import type { AppBindings } from "./env";
import { isMisaConfigured, updateMisaSaleOrderPayment } from "./misa";
import { OUTBOX_BATCH_SIZE, outboxRetryAt } from "./outbox-schedule";

export const MISA_PAYMENT_MAX_ATTEMPTS = 10;
const CLAIM_LEASE_MS = 5 * 60 * 1000;

/** Orders whose received amount MISA has not been told yet and whose retry backoff has elapsed. */
function duePaymentSync(now = new Date()) {
  return and(
    eq(orders.misaSyncStatus, "synced"),
    isNotNull(orders.misaSaleOrderId),
    gt(orders.paidAmount, orders.misaPaymentSyncedAmount),
    lt(orders.misaPaymentAttemptCount, MISA_PAYMENT_MAX_ATTEMPTS),
    or(isNull(orders.misaPaymentNextAttemptAt), lte(orders.misaPaymentNextAttemptAt, now)),
  );
}

/**
 * Backlog sweep for the scheduled task: reports received bank transfers to MISA for every due
 * order. Claimed rows are skipped by overlapping runs, and failures back off exponentially.
 * Request handlers push only the orders they just credited ({@link pushMisaPaymentsForOrders}).
 */
export async function processMisaPaymentSyncs(env: AppBindings) {
  if (!isMisaConfigured(env)) return;
  const db = getDb(env);
  const due = duePaymentSync();
  const candidates = await db.select({ id: orders.id }).from(orders).where(due).limit(OUTBOX_BATCH_SIZE);

  for (const { id } of candidates) {
    await pushClaimedPayment(env, id, due);
  }
}

/**
 * Pushes the payments a request just credited (webhook delivery, admin assignment) without
 * touching the rest of the backlog. Orders still in retry backoff are left to the scheduled sweep.
 */
export async function pushMisaPaymentsForOrders(env: AppBindings, orderIds: readonly number[]) {
  if (orderIds.length === 0 || !isMisaConfigured(env)) return;
  const due = duePaymentSync();
  for (const id of new Set(orderIds)) {
    await pushClaimedPayment(env, id, due);
  }
}

/**
 * Pushes one order's received amount to MISA now. Used by the admin "push payment again" action
 * after its retry state was reset; does nothing when the order is not due.
 */
export async function processMisaPaymentSyncForOrder(env: AppBindings, orderId: number) {
  if (!isMisaConfigured(env)) return;
  await pushClaimedPayment(env, orderId, and(
    eq(orders.misaSyncStatus, "synced"),
    isNotNull(orders.misaSaleOrderId),
    gt(orders.paidAmount, orders.misaPaymentSyncedAmount),
  ));
}

async function pushClaimedPayment(env: AppBindings, id: number, due: SQL | undefined) {
  const db = getDb(env);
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
  if (!claimed?.saleOrderId) return;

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
    bankhubLogger.info({
      event: "misa.payment.synced",
      orderId: id,
      misaSaleOrderId: claimed.saleOrderId,
      paidAmount: claimed.paidAmount,
    });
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
    bankhubLogger.error({
      event: "misa.payment.failed",
      orderId: id,
      misaSaleOrderId: claimed.saleOrderId,
      attempts,
      message,
    });
  }
}
