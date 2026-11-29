import { and, eq, isNull, lt, lte, or } from "drizzle-orm";
import { getDb } from "../db/client";
import { orders } from "../db/schema";
import type { AppBindings } from "./env";
import { isMisaConfigured, syncMisaOrder } from "./misa";
import { OUTBOX_BATCH_SIZE, outboxRetryAt } from "./outbox-schedule";

/** After this many failed attempts an order stays `failed` until an admin retries it by hand. */
export const MISA_MAX_AUTO_ATTEMPTS = 10;
const CLAIM_LEASE_MS = 5 * 60 * 1000;

/** When the next background retry of a failed MISA sync should run. */
export function nextMisaRetryAt(attempts: number) {
  return new Date(outboxRetryAt(attempts));
}

/** Retries orders whose MISA synchronization failed, with exponential backoff. */
export async function processMisaOrderRetries(env: AppBindings) {
  if (!isMisaConfigured(env)) return;
  const db = getDb(env);
  const due = and(
    eq(orders.misaSyncStatus, "failed"),
    lt(orders.misaAttemptCount, MISA_MAX_AUTO_ATTEMPTS),
    or(isNull(orders.misaNextAttemptAt), lte(orders.misaNextAttemptAt, new Date())),
  );
  const candidates = await db
    .select({ id: orders.id })
    .from(orders)
    .where(due)
    .limit(OUTBOX_BATCH_SIZE);

  for (const { id } of candidates) {
    // Claim by pushing the next attempt out, so overlapping runs or replicas skip this order.
    const [claimed] = await db
      .update(orders)
      .set({ misaNextAttemptAt: new Date(Date.now() + CLAIM_LEASE_MS) })
      .where(and(eq(orders.id, id), due))
      .returning({ id: orders.id, attempts: orders.misaAttemptCount });
    if (!claimed) continue;

    const attempts = claimed.attempts + 1;
    try {
      const synced = await syncMisaOrder(env, id);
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
        .where(eq(orders.id, id));
    } catch (error) {
      await db
        .update(orders)
        .set({
          misaSyncStatus: "failed",
          misaLastError: error instanceof Error ? error.message : "MISA order synchronization failed",
          misaAttemptCount: attempts,
          misaNextAttemptAt: nextMisaRetryAt(attempts),
        })
        .where(eq(orders.id, id));
    }
  }
}
