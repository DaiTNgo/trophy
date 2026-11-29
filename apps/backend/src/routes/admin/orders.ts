import { and, desc, eq, inArray } from "drizzle-orm";
import { Hono, type Context } from "hono";
import * as v from "valibot";
import { getDb } from "../../db/client";
import { bankhubLogger } from "../../lib/bankhub";
import {
  initializeBankhubForOrder,
  listOrderPaymentTransactions,
  parseBankhubBank,
  type PaymentTransactionRow,
} from "../../lib/bankhub-payments";
import {
  orderItems,
  orderItemMediaTransferAssets,
  orderItemMediaTransfers,
  orders,
  storageCleanupJobs,
} from "../../db/schema";
import { getAdminSession } from "../../lib/admin-session";
import type { AppEnv } from "../../lib/env";
import {
  deleteMisaSaleOrders,
  checkMisaSaleOrderById,
  isMisaConfigured,
  MisaRequestError,
  resolveMisaPayStatus,
  syncMisaOrder,
} from "../../lib/misa";
import { processMisaPaymentSyncForOrder } from "../../lib/misa-payment-sync";
import {
  buildCustomizationValueSummaries,
  parseBackgroundSnapshot,
  parseCustomizationSnapshot,
  parseDifferentShippingAddress,
  parseOrderAddress,
  parseVatDetails,
  parseProductSnapshot,
  parseVariantSnapshot,
} from "../../lib/order-utils";
import { parseJson, parseParams } from "../../lib/validation";
import { nextMisaRetryAt } from "../../lib/misa-order-retry";
import { storageCleanupJobValues } from "../../lib/storage-cleanup-outbox";

const orderNumberParamsSchema = v.object({
  orderNumber: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(255)),
});

const positiveIntParam = v.pipe(
  v.string(),
  v.transform((input) => Number(input)),
  v.number(),
  v.integer(),
  v.minValue(1),
);

const orderItemParamsSchema = v.object({
  orderNumber: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(255)),
  itemId: positiveIntParam,
});

const orderItemProductionUpdateSchema = v.object({
  productionStatus: v.picklist(["not_required", "pending_review", "ready"]),
});

type OrderRow = typeof orders.$inferSelect;
type OrderItemRow = typeof orderItems.$inferSelect;

function serializeAdminPayment(orderRow: OrderRow, transactionRows: PaymentTransactionRow[]) {
  return {
    // Amount received beyond the order total (customer transferred too much); needs a manual refund decision.
    overpaidAmount: Math.max(orderRow.paidAmount - orderRow.totalAmount, 0),
    bankhubStatus: orderRow.bankhubStatus,
    bankhubLastError: orderRow.bankhubLastError,
    bankhubInitializedAt: orderRow.bankhubInitializedAt?.toISOString() ?? null,
    paymentDescription: orderRow.paymentDescription,
    vietQrUrl: orderRow.vietQrUrl,
    bank: parseBankhubBank(orderRow.bankhubBankJson),
    paidAmount: orderRow.paidAmount,
    paidAt: orderRow.paidAt?.toISOString() ?? null,
    transactions: transactionRows.map((row) => ({
      id: row.id,
      transId: row.transId,
      bankTransId: row.bankTransId,
      amount: row.amount,
      description: row.description,
      transTime: row.transTime?.toISOString() ?? null,
      confirmType: row.confirmType,
      matchStatus: row.matchStatus,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

function serializeAdminOrderDetail(
  orderRow: OrderRow,
  itemRows: OrderItemRow[],
  transactionRows: PaymentTransactionRow[] = [],
) {
  const primaryAddress = parseOrderAddress(orderRow.primaryAddressJson);
  const shippingAddress = parseDifferentShippingAddress(orderRow.shippingAddressJson);
  const vat = parseVatDetails(orderRow.vatDetailsJson);

  return {
    id: orderRow.id,
    orderNumber: orderRow.orderNumber,
    paymentStatus: orderRow.paymentStatus,
    paymentMethod: orderRow.paymentMethod,
    customer: {
      name: orderRow.customerName,
      phone: orderRow.customerPhone,
      email: orderRow.customerEmail,
    },
    primaryAddress,
    shippingAddress,
    notes: orderRow.notes,
    vat,
    misa: serializeMisaStatus(orderRow),
    payment: serializeAdminPayment(orderRow, transactionRows),
    totals: {
      subtotalAmount: orderRow.subtotalAmount,
      totalAmount: orderRow.totalAmount,
      currencyCode: orderRow.currencyCode,
      itemCount: orderRow.itemCount,
    },
    createdAt: orderRow.createdAt.toISOString(),
    updatedAt: orderRow.updatedAt.toISOString(),
    items: itemRows.map((item) => {
      const productSnapshot = parseProductSnapshot(item.productSnapshotJson);
      const variantSnapshot = parseVariantSnapshot(item.variantSnapshotJson);
      const backgroundSnapshot = parseBackgroundSnapshot(item.backgroundSnapshotJson);
      const customizationSnapshot = parseCustomizationSnapshot(item.customizationSnapshotJson);
      return {
        id: item.id,
        quantity: item.quantity,
        unitPriceAmount: item.unitPriceAmount,
        lineSubtotalAmount: item.lineSubtotalAmount,
        productionStatus: item.productionStatus,
        product: productSnapshot,
        variant: variantSnapshot,
        background: backgroundSnapshot,
        customization: customizationSnapshot
          ? {
              values: buildCustomizationValueSummaries(customizationSnapshot),
              hasRenderedDesign: true,
              preview: {
                values: customizationSnapshot.values,
                templateSnapshot: customizationSnapshot.templateSnapshot,
              },
            }
          : null,
      };
    }),
  };
}

export const MISA_CANCELLED_ORDER_STATUS = "Đã hủy bỏ";

function serializeMisaStatus(order: OrderRow) {
  return {
    syncStatus: order.misaSyncStatus,
    saleOrderId: order.misaSaleOrderId,
    saleOrderNo: order.misaSaleOrderNo,
    lastError: order.misaLastError,
    attemptCount: order.misaAttemptCount,
    syncedAt: order.misaSyncedAt?.toISOString() ?? null,
    paymentSyncedAmount: order.misaPaymentSyncedAmount,
    paymentAttemptCount: order.misaPaymentAttemptCount,
    paymentLastError: order.misaPaymentLastError,
    // Snapshot of the MISA SaleOrder, refreshed by misa/check (verbatim MISA labels).
    orderStatus: order.misaOrderStatus,
    revenueStatus: order.misaRevenueStatus,
    payStatus: order.misaPayStatus,
    statusCheckedAt: order.misaStatusCheckedAt?.toISOString() ?? null,
    // MISA's pay_status disagrees with what trophy's received amount implies.
    payDrift: order.misaPayStatus != null &&
      order.misaPayStatus !== resolveMisaPayStatus(order.paidAmount, order.totalAmount),
    cancelledButPaid: order.misaOrderStatus === MISA_CANCELLED_ORDER_STATUS && order.paidAmount > 0,
  };
}

async function getOrderDetail(db: ReturnType<typeof getDb>, orderNumber: string) {
  const orderRow = (await db.select().from(orders).where(eq(orders.orderNumber, orderNumber)).limit(1))[0];

  if (!orderRow) {
    return null;
  }

  const itemRows = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, orderRow.id))
    .orderBy(orderItems.id);
  const transactionRows = await listOrderPaymentTransactions(db, orderRow.id);

  return serializeAdminOrderDetail(orderRow, itemRows, transactionRows);
}

function isPurgeEligible(order: Pick<OrderRow, "paymentStatus" | "paidAmount">) {
  return order.paymentStatus === "pending" && order.paidAmount === 0;
}

async function requireSuperAdmin(c: Context<AppEnv>) {
  const session = await getAdminSession(c.env, c.req.raw.headers);
  return session?.user && (session.user as { role?: string }).role === "super-admin";
}

function parseMisaSaleOrderId(value: string) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

async function synchronizeOrderWithMisa(
  db: ReturnType<typeof getDb>,
  order: OrderRow,
  bindings: AppEnv["Bindings"],
) {
  try {
    const synced = await syncMisaOrder(bindings, order.id);
    await db
      .update(orders)
      .set({
        misaSyncStatus: "synced",
        misaSaleOrderId: synced.saleOrderId,
        misaSaleOrderNo: synced.saleOrderNumber,
        misaLastError: null,
        misaAttemptCount: order.misaAttemptCount + 1,
        misaSyncedAt: new Date(),
        misaNextAttemptAt: null,
      })
      .where(eq(orders.id, order.id));
    return { ok: true as const };
  } catch (error) {
    const message = error instanceof Error ? error.message : "MISA order synchronization failed";
    await db
      .update(orders)
      .set({
        misaSyncStatus: "failed",
        misaLastError: message,
        misaAttemptCount: order.misaAttemptCount + 1,
        misaNextAttemptAt: nextMisaRetryAt(order.misaAttemptCount + 1),
      })
      .where(eq(orders.id, order.id));
    return { ok: false as const, message };
  }
}

export const adminOrdersRoute = new Hono<AppEnv>()
  .get("/", async (c) => {
    const db = getDb(c.env);
    const orderRows = await db
      .select({
        orderNumber: orders.orderNumber,
        paymentStatus: orders.paymentStatus,
        paidAmount: orders.paidAmount,
        misaOrderStatus: orders.misaOrderStatus,
        misaRevenueStatus: orders.misaRevenueStatus,
        customerName: orders.customerName,
        customerEmail: orders.customerEmail,
        totalAmount: orders.totalAmount,
        currencyCode: orders.currencyCode,
        itemCount: orders.itemCount,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .orderBy(desc(orders.createdAt));

    return c.json(
      {
        orders: orderRows.map((row) => ({
          orderNumber: row.orderNumber,
          paymentStatus: row.paymentStatus,
          paidAmount: row.paidAmount,
          misaOrderStatus: row.misaOrderStatus,
          misaRevenueStatus: row.misaRevenueStatus,
          customerName: row.customerName,
          customerEmail: row.customerEmail,
          totalAmount: row.totalAmount,
          currencyCode: row.currencyCode,
          itemCount: row.itemCount,
          createdAt: row.createdAt.toISOString(),
        })),
      },
      200,
    );
  })
  .get("/:orderNumber", async (c) => {
    const parsed = parseParams(c, orderNumberParamsSchema);
    if (!parsed.success) {
      return parsed.response;
    }

    const db = getDb(c.env);
    const order = await getOrderDetail(db, parsed.output.orderNumber);

    if (!order) {
      return c.json({ error: "Order not found" }, 404);
    }

    return c.json({ order }, 200);
  })
  .post("/:orderNumber/bankhub/initialize", async (c) => {
    const parsed = parseParams(c, orderNumberParamsSchema);
    if (!parsed.success) return parsed.response;

    const db = getDb(c.env);
    const [existingOrder] = await db.select().from(orders)
      .where(eq(orders.orderNumber, parsed.output.orderNumber)).limit(1);
    if (!existingOrder) return c.json({ error: "Order not found" }, 404);
    if (existingOrder.paymentMethod !== "bank_transfer") {
      return c.json({ error: "Only bank-transfer orders use BankHub" }, 409);
    }
    if (existingOrder.paymentStatus !== "pending") {
      return c.json({ error: "BankHub can only be initialized for unpaid orders" }, 409);
    }

    const session = await getAdminSession(c.env, c.req.raw.headers);
    bankhubLogger.info({
      event: "bankhub.admin.reinitialize",
      orderNumber: existingOrder.orderNumber,
      previousStatus: existingOrder.bankhubStatus,
      userId: session?.user.id ?? null,
    });
    await initializeBankhubForOrder(db, c.env, existingOrder, undefined, "admin");
    const order = await getOrderDetail(db, parsed.output.orderNumber);
    if (!order) return c.json({ error: "Order not found" }, 404);
    return c.json({ order }, 200);
  })
  .post("/:orderNumber/misa/connect", async (c) => {
    if (!(await requireSuperAdmin(c))) {
      return c.json({ error: "Forbidden" }, 403);
    }
    const parsed = parseParams(c, orderNumberParamsSchema);
    if (!parsed.success) return parsed.response;
    if (!isMisaConfigured(c.env)) {
      return c.json({ error: "MISA integration is not configured" }, 503);
    }

    const db = getDb(c.env);
    const existingOrder = (await db.select().from(orders)
      .where(eq(orders.orderNumber, parsed.output.orderNumber)).limit(1))[0];
    if (!existingOrder) return c.json({ error: "Order not found" }, 404);

    const result = await synchronizeOrderWithMisa(db, existingOrder, c.env);
    if (!result.ok) return c.json({ error: result.message }, 502);
    const order = await getOrderDetail(db, parsed.output.orderNumber);
    if (!order) return c.json({ error: "Order not found" }, 404);
    return c.json({ order }, 200);
  })
  .post("/:orderNumber/misa/check", async (c) => {
    const parsed = parseParams(c, orderNumberParamsSchema);
    if (!parsed.success) return parsed.response;
    const db = getDb(c.env);
    const existingOrder = (await db.select().from(orders).where(eq(orders.orderNumber, parsed.output.orderNumber)).limit(1))[0];
    if (!existingOrder) return c.json({ error: "Order not found" }, 404);
    if (
      !["synced", "missing"].includes(existingOrder.misaSyncStatus) ||
      !existingOrder.misaSaleOrderId ||
      !isMisaConfigured(c.env)
    ) {
      return c.json({ misa: serializeMisaStatus(existingOrder) }, 200);
    }
    try {
      const result = await checkMisaSaleOrderById(c.env, existingOrder.misaSaleOrderId);
      console.info("MISA SaleOrder presence check", {
        orderId: existingOrder.id,
        misaSaleOrderId: existingOrder.misaSaleOrderId,
        found: result.found,
        responseHadData: result.responseHadData,
      });
      await db.update(orders).set(result.found
        ? {
            misaSyncStatus: "synced",
            misaLastError: null,
            ...(result.snapshot
              ? {
                  misaOrderStatus: result.snapshot.orderStatus,
                  misaRevenueStatus: result.snapshot.revenueStatus,
                  misaPayStatus: result.snapshot.payStatus,
                  misaStatusCheckedAt: new Date(),
                }
              : {}),
          }
        : result.responseHadData
          ? { misaSyncStatus: "missing", misaLastError: "MISA SaleOrder no longer exists" }
          // A malformed but successful response is inconclusive. Preserve the link
          // rather than claiming that MISA deleted a record.
          : { misaSyncStatus: "synced", misaLastError: null },
      ).where(eq(orders.id, existingOrder.id));
    } catch (error) {
      await db.update(orders).set(error instanceof MisaRequestError && error.status === 404
        ? { misaSyncStatus: "missing", misaLastError: "MISA SaleOrder no longer exists" }
        : { misaLastError: error instanceof Error ? error.message : "MISA presence check failed" },
      ).where(eq(orders.id, existingOrder.id));
    }
    const checkedOrder = (await db.select().from(orders).where(eq(orders.id, existingOrder.id)).limit(1))[0];
    if (!checkedOrder) return c.json({ error: "Order not found" }, 404);
    return c.json({ misa: serializeMisaStatus(checkedOrder) }, 200);
  })
  .post("/:orderNumber/misa/refresh", async (c) => {
    if (!(await requireSuperAdmin(c))) {
      return c.json({ error: "Forbidden" }, 403);
    }
    const parsed = parseParams(c, orderNumberParamsSchema);
    if (!parsed.success) return parsed.response;
    if (!isMisaConfigured(c.env)) {
      return c.json({ error: "MISA integration is not configured" }, 503);
    }

    const db = getDb(c.env);
    const existingOrder = (await db.select().from(orders)
      .where(eq(orders.orderNumber, parsed.output.orderNumber)).limit(1))[0];
    if (!existingOrder) return c.json({ error: "Order not found" }, 404);

    const result = await synchronizeOrderWithMisa(db, existingOrder, c.env);
    if (!result.ok) return c.json({ error: result.message }, 502);
    const order = await getOrderDetail(db, parsed.output.orderNumber);
    if (!order) return c.json({ error: "Order not found" }, 404);
    return c.json({ order }, 200);
  })
  .post("/:orderNumber/misa/disconnect", async (c) => {
    if (!(await requireSuperAdmin(c))) {
      return c.json({ error: "Forbidden" }, 403);
    }
    const parsed = parseParams(c, orderNumberParamsSchema);
    if (!parsed.success) return parsed.response;

    const db = getDb(c.env);
    const existingOrder = (await db.select().from(orders)
      .where(eq(orders.orderNumber, parsed.output.orderNumber)).limit(1))[0];
    if (!existingOrder) return c.json({ error: "Order not found" }, 404);

    await db.update(orders).set({
      misaSyncStatus: "disconnected",
      misaSaleOrderId: null,
      misaSaleOrderNo: null,
      misaLastError: null,
    }).where(eq(orders.id, existingOrder.id));
    const order = await getOrderDetail(db, parsed.output.orderNumber);
    if (!order) return c.json({ error: "Order not found" }, 404);
    return c.json({ order }, 200);
  })
  .delete("/:orderNumber", async (c) => {
    if (!(await requireSuperAdmin(c))) {
      return c.json({ error: "Forbidden" }, 403);
    }

    const parsed = parseParams(c, orderNumberParamsSchema);
    if (!parsed.success) {
      return parsed.response;
    }

    const db = getDb(c.env);
    const order = (await db
      .select()
      .from(orders)
      .where(eq(orders.orderNumber, parsed.output.orderNumber)).limit(1))[0];

    if (!order) {
      return c.json({ error: "Order not found" }, 404);
    }

    if (!isPurgeEligible(order)) {
      return c.json(
        { error: "Only orders without any received payment can be permanently deleted" },
        409,
      );
    }

    if (order.misaSaleOrderId) {
      const misaSaleOrderId = parseMisaSaleOrderId(order.misaSaleOrderId);
      if (!misaSaleOrderId) {
        return c.json({ error: "Stored MISA SaleOrder ID is invalid; local order was preserved" }, 409);
      }

      try {
        await deleteMisaSaleOrders(c.env, [misaSaleOrderId]);
      } catch (error) {
        if (!(error instanceof MisaRequestError && error.status === 404)) {
          console.error("MISA SaleOrder deletion failed; local order preserved", {
            orderNumber: order.orderNumber,
            misaSaleOrderId,
            error,
          });
          return c.json({ error: "MISA SaleOrder could not be deleted; local order was preserved" }, 502);
        }
      }
    }

    const itemRows = await db
      .select({ id: orderItems.id })
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id));
    const itemIds = itemRows.map((item) => item.id);
    const transferRows = itemIds.length > 0
      ? await db
        .select({ id: orderItemMediaTransfers.id })
        .from(orderItemMediaTransfers)
        .where(inArray(orderItemMediaTransfers.orderItemId, itemIds))
      : [];
    const transferIds = transferRows.map((transfer) => transfer.id);
    const assetRows = transferIds.length > 0
      ? await db
        .select({ targetObjectKey: orderItemMediaTransferAssets.targetObjectKey })
        .from(orderItemMediaTransferAssets)
        .where(inArray(orderItemMediaTransferAssets.transferId, transferIds))
      : [];

    await db.transaction(async (tx) => {
for (const statement of [
      ...(transferIds.length > 0
        ? [tx.delete(orderItemMediaTransferAssets).where(inArray(orderItemMediaTransferAssets.transferId, transferIds))]
        : []),
      ...(itemIds.length > 0
        ? [tx.delete(orderItemMediaTransfers).where(inArray(orderItemMediaTransfers.orderItemId, itemIds))]
        : []),
      ...(assetRows.length > 0
        ? [tx.insert(storageCleanupJobs).values(storageCleanupJobValues(assetRows.map((asset) => asset.targetObjectKey))).onConflictDoNothing()]
        : []),
      tx.delete(orderItems).where(eq(orderItems.orderId, order.id)),
      tx.delete(orders).where(eq(orders.id, order.id)),
    ]) {
await statement
}
});

    return c.json({ deleted: true }, 200);
  })
  .post("/:orderNumber/misa/payment/retry", async (c) => {
    const parsed = parseParams(c, orderNumberParamsSchema);
    if (!parsed.success) return parsed.response;
    if (!isMisaConfigured(c.env)) {
      return c.json({ error: "MISA integration is not configured" }, 503);
    }

    const db = getDb(c.env);
    const [existingOrder] = await db.select().from(orders)
      .where(eq(orders.orderNumber, parsed.output.orderNumber)).limit(1);
    if (!existingOrder) return c.json({ error: "Order not found" }, 404);
    if (existingOrder.misaSyncStatus !== "synced" || !existingOrder.misaSaleOrderId) {
      return c.json({ error: "Order has no synced MISA SaleOrder" }, 409);
    }

    // Forget what MISA was told so the full received amount is pushed again (MISA stores absolute
    // totals, so re-sending is idempotent), and lift the exhausted retry budget.
    await db.update(orders).set({
      misaPaymentSyncedAmount: 0,
      misaPaymentAttemptCount: 0,
      misaPaymentNextAttemptAt: null,
      misaPaymentLastError: null,
    }).where(eq(orders.id, existingOrder.id));
    const session = await getAdminSession(c.env, c.req.raw.headers);
    bankhubLogger.info({
      event: "misa.payment.admin_retry",
      orderNumber: existingOrder.orderNumber,
      previousAttempts: existingOrder.misaPaymentAttemptCount,
      userId: session?.user.id ?? null,
    });
    await processMisaPaymentSyncForOrder(c.env, existingOrder.id);

    const order = await getOrderDetail(db, parsed.output.orderNumber);
    if (!order) return c.json({ error: "Order not found" }, 404);
    return c.json({ order }, 200);
  })
  .patch("/:orderNumber/items/:itemId/production", async (c) => {
    const parsedParams = parseParams(c, orderItemParamsSchema);
    if (!parsedParams.success) {
      return parsedParams.response;
    }

    const parsedBody = await parseJson(c, orderItemProductionUpdateSchema);
    if (!parsedBody.success) {
      return parsedBody.response;
    }

    const db = getDb(c.env);
    const orderRow = (await db
      .select()
      .from(orders)
      .where(eq(orders.orderNumber, parsedParams.output.orderNumber)).limit(1))[0];

    if (!orderRow) {
      return c.json({ error: "Order not found" }, 404);
    }

    const itemRow = (await db
      .select()
      .from(orderItems)
      .where(and(eq(orderItems.id, parsedParams.output.itemId), eq(orderItems.orderId, orderRow.id))).limit(1))[0];

    if (!itemRow) {
      return c.json({ error: "Order item not found" }, 404);
    }

    await db
      .update(orderItems)
      .set({ productionStatus: parsedBody.output.productionStatus })
      .where(and(eq(orderItems.id, parsedParams.output.itemId), eq(orderItems.orderId, orderRow.id)));

    const order = await getOrderDetail(db, parsedParams.output.orderNumber);
    if (!order) {
      return c.json({ error: "Order not found" }, 404);
    }

    return c.json({ order }, 200);
  });
