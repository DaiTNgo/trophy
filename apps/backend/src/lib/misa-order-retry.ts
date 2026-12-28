import { and, eq, isNull, lt, lte, or, type SQL } from "drizzle-orm";
import { getDb } from "../db/client";
import { orders } from "../db/schema";
import { buildAdminOrderUrl } from "./admin-order-url";
import type { AppBindings } from "./env";
import { logger } from "./logger";
import { isMisaConfigured, syncMisaOrder, type SyncedMisaOrder } from "./misa";
import { pushMisaPaymentsForOrders } from "./misa-payment-sync";
import { OUTBOX_BATCH_SIZE, outboxRetryAt } from "./outbox-schedule";
import { sanitizeAlertText } from "./telegram-alert";

/** After this many failed attempts an order stays `failed` until an admin retries it by hand. */
export const MISA_MAX_AUTO_ATTEMPTS = 10;
const CLAIM_LEASE_MS = 5 * 60 * 1000;

/** When the next background retry of a failed MISA sync should run. */
export function nextMisaRetryAt(attempts: number) {
  return new Date(outboxRetryAt(attempts));
}

/**
 * Orders waiting for their MISA SaleOrder: queued by checkout (`pending` with a scheduled attempt)
 * or failed earlier, under the attempt limit, whose scheduled attempt has come.
 * A `pending` order without a schedule was never queued (MISA was not configured) and is left alone.
 */
function dueOrderSync(now = new Date()) {
  return and(
    lt(orders.misaAttemptCount, MISA_MAX_AUTO_ATTEMPTS),
    or(
      and(
        eq(orders.misaSyncStatus, "failed"),
        or(isNull(orders.misaNextAttemptAt), lte(orders.misaNextAttemptAt, now)),
      ),
      and(eq(orders.misaSyncStatus, "pending"), lte(orders.misaNextAttemptAt, now)),
    ),
  );
}

function failureTitle(attempts: number, retryAt: Date) {
  if (attempts >= MISA_MAX_AUTO_ATTEMPTS)
    return `Đơn chưa gửi được sang MISA (lần ${attempts}). Đã hết lượt tự gửi lại, cần gửi lại trong admin.`;
  const time = retryAt.toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
  });
  return `Đơn chưa gửi được sang MISA (lần ${attempts}/${MISA_MAX_AUTO_ATTEMPTS}). Tự gửi lại sau ${time}.`;
}

/** Tells the operator's Telegram chat about a SaleOrder that is new in MISA. */
function reportSynced(
  env: AppBindings,
  orderId: number,
  attempts: number,
  synced: SyncedMisaOrder,
) {
  if (synced.alreadyLinked) return;
  const { saleOrderId, saleOrderNumber, warnings } = synced;
  const fields = {
    event: "misa.order.synced",
    orderId,
    saleOrderNumber,
    attempts,
    adminUrl: buildAdminOrderUrl(env.ADMIN_APP_ORIGIN, orderId),
    alertKey: `misa.order.synced:${orderId}:${saleOrderId}`,
  };
  if (warnings)
    logger.warn({
      ...fields,
      // The log file is kept on disk, so the shopper's phone is masked here already.
      warnings: warnings.map(sanitizeAlertText),
      alertKind: "warning",
      alertTitle: "Đơn đã sang MISA nhưng cần kiểm tra",
    });
  else logger.info({ ...fields, alertKind: "success", alertTitle: "Đơn mới đã sang MISA" });
}

export type MisaOrderSyncResult = { ok: true } | { ok: false; message: string };

/**
 * Creates (or finds) the order's MISA SaleOrder and records the outcome on the order: the link on
 * success, the error plus the next retry time on failure. The single place that writes a sync result.
 * On success, a payment received while the order was missing from MISA is reported right away.
 */
export async function runMisaOrderSync(
  env: AppBindings,
  orderId: number,
  attempts: number,
): Promise<MisaOrderSyncResult> {
  const db = getDb(env);
  let synced: SyncedMisaOrder;
  try {
    synced = await syncMisaOrder(env, orderId);
    await db
      .update(orders)
      .set({
        misaSyncStatus: "synced",
        misaSaleOrderId: synced.saleOrderId,
        misaSaleOrderNo: synced.saleOrderNumber,
        misaLastError: null,
        misaAttemptCount: attempts,
        misaSyncedAt: new Date(),
        misaNextAttemptAt: null,
      })
      .where(eq(orders.id, orderId));
  } catch (error) {
    const message = error instanceof Error ? error.message : "MISA order synchronization failed";
    const retryAt = nextMisaRetryAt(attempts);
    await db
      .update(orders)
      .set({
        misaSyncStatus: "failed",
        misaLastError: message,
        misaAttemptCount: attempts,
        misaNextAttemptAt: retryAt,
      })
      .where(eq(orders.id, orderId));
    logger.error({
      event: "misa.order.failed",
      orderId,
      attempts,
      message,
      adminUrl: buildAdminOrderUrl(env.ADMIN_APP_ORIGIN, orderId),
      alertTitle: failureTitle(attempts, retryAt),
      // Every order and every retry is its own alert, even when the reason is the same.
      alertKey: `misa.order.failed:${orderId}:${attempts}`,
    });
    return { ok: false, message };
  }

  reportSynced(env, orderId, attempts, synced);
  await pushMisaPaymentsForOrders(env, [orderId]).catch((error) =>
    logger.error({ event: "misa.payment.trigger_failed", orderId, err: error }),
  );
  return { ok: true };
}

/** Claims the order by pushing its next attempt out (so overlapping runs skip it), then syncs it. */
async function claimAndSync(
  env: AppBindings,
  orderId: number,
  due: SQL | undefined,
): Promise<MisaOrderSyncResult | null> {
  const [claimed] = await getDb(env)
    .update(orders)
    .set({ misaNextAttemptAt: new Date(Date.now() + CLAIM_LEASE_MS) })
    .where(and(eq(orders.id, orderId), due))
    .returning({ attempts: orders.misaAttemptCount });
  if (!claimed) return null;
  return runMisaOrderSync(env, orderId, claimed.attempts + 1);
}

/**
 * Syncs a just-created order to MISA right away; checkout waits for it (with a deadline). A failure
 * is recorded on the order, and if this attempt is lost (restart, MISA down) the order is still due,
 * so the scheduled sweep picks it up. Returns null when MISA is off or the order was not due.
 */
export async function syncQueuedMisaOrder(
  env: AppBindings,
  orderId: number,
): Promise<MisaOrderSyncResult | null> {
  if (!isMisaConfigured(env)) return null;
  return claimAndSync(env, orderId, dueOrderSync());
}

/** Scheduled sweep: syncs queued and failed orders, with exponential backoff between attempts. */
export async function processMisaOrderRetries(env: AppBindings) {
  if (!isMisaConfigured(env)) return;
  const due = dueOrderSync();
  const candidates = await getDb(env)
    .select({ id: orders.id })
    .from(orders)
    .where(due)
    .limit(OUTBOX_BATCH_SIZE);

  for (const { id } of candidates) {
    await claimAndSync(env, id, due);
  }
}
