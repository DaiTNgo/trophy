import { and, desc, eq, isNull, lte, ne, or } from "drizzle-orm";
import type { Database, DbExecutor } from "../db/client";
import { orders, paymentTransactions } from "../db/schema";
import {
  BankhubRequestError,
  bankhubLogger,
  createBankhubTransaction,
  type BankhubBankSnapshot,
  type BankhubConfig,
  type BankhubCustomer,
} from "./bankhub";
import { loadBankhubConfig } from "./bankhub-settings";
import type { AppBindings } from "./env";
import { fromOrderReference, toOrderReference } from "./payment-reference";
import { parseOrderAddress, parseVatDetails } from "./order-utils";

export type OrderRow = typeof orders.$inferSelect;
export type PaymentTransactionRow = typeof paymentTransactions.$inferSelect;
export type BankhubStatus = "pending" | "initialized" | "failed" | "not_configured";

// ─── Pure helpers ──────────────────────────────────────────────────────────────

/** Customer block shared by transaction init (3.2.2) and webhook responses (3.2.3). */
export function buildBankhubCustomer(
  order: Pick<
    OrderRow,
    "customerName" | "customerPhone" | "customerEmail" | "vatDetailsJson" | "primaryAddressJson"
  >,
): BankhubCustomer {
  const vat = parseVatDetails(order.vatDetailsJson);
  const address = vat?.address || parseOrderAddress(order.primaryAddressJson)?.line1 || "";
  return {
    name: vat?.name || order.customerName,
    email: vat?.email || order.customerEmail || "",
    phoneNumber: order.customerPhone,
    ...(vat?.taxId ? { taxNo: vat.taxId } : {}),
    ...(address ? { address } : {}),
  };
}

export function parseBankhubBank(value: string | null): BankhubBankSnapshot | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as BankhubBankSnapshot;
  } catch {
    return null;
  }
}

/** Accumulates an incoming transfer; the order becomes `paid` once the total is covered and stays paid. */
export function applyIncomingPayment(
  order: Pick<OrderRow, "paidAmount" | "totalAmount" | "paymentStatus" | "paidAt">,
  amount: number,
  now: Date,
) {
  const paidAmount = order.paidAmount + amount;
  const becomesPaid = order.paymentStatus !== "paid" && paidAmount >= order.totalAmount;
  return {
    paidAmount,
    paymentStatus: becomesPaid ? "paid" : order.paymentStatus,
    paidAt: becomesPaid ? now : order.paidAt,
  };
}

export function serializeShopperPayment(order: OrderRow) {
  return {
    bankhubStatus: order.bankhubStatus as BankhubStatus,
    paymentDescription: order.bankhubStatus === "initialized" ? order.paymentDescription : null,
    vietQrUrl: order.bankhubStatus === "initialized" ? order.vietQrUrl : null,
    bank: order.bankhubStatus === "initialized" ? parseBankhubBank(order.bankhubBankJson) : null,
  };
}

// ─── Transaction initialization ───────────────────────────────────────────────

/**
 * Calls JETPAY 3.2.2 for a bank-transfer order and persists the outcome. Never throws for
 * BankHub problems: failure and "not configured" are stored on the order instead.
 */
export async function initializeBankhubForOrder(
  db: Database,
  bindings: AppBindings,
  order: OrderRow,
  config?: BankhubConfig | null,
  trigger: "checkout" | "payment_instructions" | "admin" = "checkout",
): Promise<OrderRow> {
  const resolved = config === undefined ? await loadBankhubConfig(db, bindings) : config;
  const logContext = {
    orderId: order.id,
    orderNumber: order.orderNumber,
    amount: order.totalAmount,
    previousStatus: order.bankhubStatus,
    trigger,
  };
  let update: Partial<OrderRow>;
  if (!resolved) {
    bankhubLogger.warn({ event: "bankhub.init.not_configured", ...logContext });
    update = { bankhubStatus: "not_configured", bankhubLastError: null };
  } else {
    bankhubLogger.info({
      event: "bankhub.init.start",
      ...logContext,
      bankCode: resolved.bankCode,
      bankAccountLast4: resolved.bankAccountNumber.slice(-4),
      domainWebsite: resolved.domainWebsite,
    });
    try {
      const result = await createBankhubTransaction(resolved, {
        orderId: toOrderReference(order.orderNumber),
        amount: order.totalAmount,
        exportInvoice: false,
        customer: buildBankhubCustomer(order),
      });
      update = {
        bankhubStatus: "initialized",
        bankhubLastError: null,
        bankhubInitializedAt: new Date(),
        paymentDescription: result.order.description,
        vietQrUrl: result.order.vietQrUrl,
        bankhubBankJson: JSON.stringify(result.bank),
      };
      bankhubLogger.info({
        event: "bankhub.init.success",
        ...logContext,
        paymentDescription: result.order.description,
        hasVietQr: Boolean(result.order.vietQrUrl),
        beneficiaryBank: result.bank.bankCode,
      });
    } catch (error) {
      bankhubLogger.error({
        event: "bankhub.init.failed",
        ...logContext,
        message: error instanceof Error ? error.message : String(error),
        status: error instanceof BankhubRequestError ? error.status : null,
        code: error instanceof BankhubRequestError ? error.code : null,
      });
      update = {
        bankhubStatus: "failed",
        bankhubLastError:
          error instanceof BankhubRequestError || error instanceof Error
            ? error.message
            : "BankHub transaction initialization failed",
      };
    }
  }
  await db.update(orders).set(update).where(eq(orders.id, order.id));
  return { ...order, ...update };
}

/** Minimum time between two shopper-requested BankHub init retries for the same order. */
export const BANKHUB_RETRY_COOLDOWN_MS = 30_000;

export type BankhubRetryResult =
  | { status: "not_found" }
  | { status: "not_awaiting_payment"; order: OrderRow }
  /** `retried`: this call ran the init; `ready`: already initialized; `cooling_down`: try after bankhubNextAttemptAt. */
  | { status: "retried" | "ready" | "cooling_down"; order: OrderRow };

/**
 * Shopper-requested retry of a failed BankHub init. The conditional update claims the order and
 * sets the cooldown in one statement, so parallel requests (two tabs, double click) cannot create
 * two JETPAY transactions for the same order; only the winner calls JETPAY.
 */
export async function retryBankhubInitialization(
  db: Database,
  bindings: AppBindings,
  orderNumber: string,
  now = new Date(),
): Promise<BankhubRetryResult> {
  const [claimed] = await db
    .update(orders)
    .set({ bankhubNextAttemptAt: new Date(now.getTime() + BANKHUB_RETRY_COOLDOWN_MS) })
    .where(
      and(
        eq(orders.orderNumber, orderNumber),
        eq(orders.paymentMethod, "bank_transfer"),
        eq(orders.paymentStatus, "pending"),
        ne(orders.bankhubStatus, "initialized"),
        or(isNull(orders.bankhubNextAttemptAt), lte(orders.bankhubNextAttemptAt, now)),
      ),
    )
    .returning();
  if (claimed) {
    return {
      status: "retried",
      order: await initializeBankhubForOrder(
        db,
        bindings,
        claimed,
        undefined,
        "payment_instructions",
      ),
    };
  }

  const [order] = await db
    .select()
    .from(orders)
    .where(eq(orders.orderNumber, orderNumber))
    .limit(1);
  if (!order) return { status: "not_found" };
  if (order.paymentMethod !== "bank_transfer" || order.paymentStatus !== "pending") {
    return { status: "not_awaiting_payment", order };
  }
  return { status: order.bankhubStatus === "initialized" ? "ready" : "cooling_down", order };
}

/** Loads the order and initializes it; used where only the id is at hand (checkout, admin retry). */
export async function initializeBankhubForOrderId(
  db: Database,
  bindings: AppBindings,
  orderId: number,
): Promise<OrderRow | null> {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) {
    bankhubLogger.error({ event: "bankhub.init.order_missing", orderId });
    return null;
  }
  return initializeBankhubForOrder(db, bindings, order, undefined, "checkout");
}

// ─── Webhook records ───────────────────────────────────────────────────────────

export type BankhubWebhookRecord = {
  orderConfirmType?: number | null;
  orderId: string;
  amount: number;
  description?: string | null;
  transId: string;
  bankTransId?: string | null;
  transTime?: string | null;
};

export type BankhubWebhookRecordResponse = {
  transId: string;
  error: number;
  message: string;
  orderAmount: number;
  customer?: BankhubCustomer;
};

export const WEBHOOK_ERROR_SUCCESS = 0;
export const WEBHOOK_ERROR_INVALID_ORDER = 1;

function parseTransTime(value: string | null | undefined) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Records one JETPAY transaction idempotently (unique transId) and applies it to the matched order.
 * A duplicate delivery returns the stored record response without touching the order again.
 */
export async function processBankhubWebhookRecord(
  db: DbExecutor,
  record: BankhubWebhookRecord,
  msgId: string,
  now = new Date(),
): Promise<BankhubWebhookRecordResponse> {
  return (await applyBankhubWebhookRecord(db, record, msgId, now)).response;
}

type AppliedWebhookRecord = {
  response: BankhubWebhookRecordResponse;
  /** The order this delivery credited; null for unmatched records and replayed duplicates. */
  creditedOrderId: number | null;
};

async function applyBankhubWebhookRecord(
  db: DbExecutor,
  record: BankhubWebhookRecord,
  msgId: string,
  now: Date,
): Promise<AppliedWebhookRecord> {
  return db.transaction(async (tx): Promise<AppliedWebhookRecord> => {
    const existing = await tx
      .select({ responseJson: paymentTransactions.responseJson })
      .from(paymentTransactions)
      .where(eq(paymentTransactions.transId, record.transId))
      .limit(1);
    if (existing[0]) {
      const replay = JSON.parse(existing[0].responseJson) as BankhubWebhookRecordResponse;
      bankhubLogger.info({
        event: "bankhub.webhook.record.duplicate",
        msgId,
        transId: record.transId,
        orderRef: record.orderId,
        amount: record.amount,
        replayedError: replay.error,
      });
      return { response: replay, creditedOrderId: null };
    }

    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.orderNumber, fromOrderReference(record.orderId)))
      .limit(1)
      .for("update");

    let response: BankhubWebhookRecordResponse;
    let matchStatus: "matched" | "unmatched";
    if (!order) {
      matchStatus = "unmatched";
      response = {
        transId: record.transId,
        error: WEBHOOK_ERROR_INVALID_ORDER,
        message: "Order not found",
        orderAmount: 0,
      };
    } else {
      // Every transfer for an existing order is credited; cancellation and refunds live in MISA.
      matchStatus = "matched";
      response = {
        transId: record.transId,
        error: WEBHOOK_ERROR_SUCCESS,
        message: "Success",
        orderAmount: order.totalAmount,
        customer: buildBankhubCustomer(order),
      };
    }

    const inserted = await tx
      .insert(paymentTransactions)
      .values({
        transId: record.transId,
        bankTransId: record.bankTransId ?? null,
        orderId: order?.id ?? null,
        orderRef: record.orderId,
        amount: record.amount,
        description: record.description ?? null,
        transTime: parseTransTime(record.transTime),
        confirmType: record.orderConfirmType ?? null,
        matchStatus,
        webhookMsgId: msgId,
        responseJson: JSON.stringify(response),
        rawRecordJson: JSON.stringify(record),
        createdAt: now,
      })
      .onConflictDoNothing({ target: paymentTransactions.transId })
      .returning({ id: paymentTransactions.id });

    if (inserted.length === 0) {
      // Lost a race with a concurrent delivery of the same transId.
      bankhubLogger.warn({ event: "bankhub.webhook.record.race", msgId, transId: record.transId });
      const [stored] = await tx
        .select({ responseJson: paymentTransactions.responseJson })
        .from(paymentTransactions)
        .where(eq(paymentTransactions.transId, record.transId))
        .limit(1);
      return {
        response: stored
          ? (JSON.parse(stored.responseJson) as BankhubWebhookRecordResponse)
          : response,
        creditedOrderId: null,
      };
    }

    const applied = order ? applyIncomingPayment(order, record.amount, now) : null;
    if (order && applied) {
      await tx.update(orders).set(applied).where(eq(orders.id, order.id));
    }

    const recordLog = {
      event: "bankhub.webhook.record",
      msgId,
      transId: record.transId,
      bankTransId: record.bankTransId ?? null,
      orderRef: record.orderId,
      orderId: order?.id ?? null,
      amount: record.amount,
      description: record.description ?? null,
      confirmType: record.orderConfirmType ?? null,
      matchStatus,
      error: response.error,
      ...(order
        ? {
            orderTotal: order.totalAmount,
            paidBefore: order.paidAmount,
            paidAfter: applied?.paidAmount ?? order.paidAmount,
            paymentStatusBefore: order.paymentStatus,
            paymentStatusAfter: applied?.paymentStatus ?? order.paymentStatus,
          }
        : {}),
    };
    if (matchStatus === "matched") bankhubLogger.info(recordLog);
    // Money arrived without a matching order: an operator has to assign it.
    else bankhubLogger.warn({ ...recordLog, alertKey: `bankhub.${matchStatus}.${record.transId}` });
    if (order && applied && applied.paymentStatus === "paid" && order.paymentStatus !== "paid") {
      bankhubLogger.info({
        event: "bankhub.order.paid",
        orderId: order.id,
        orderNumber: order.orderNumber,
        paidAmount: applied.paidAmount,
        totalAmount: order.totalAmount,
        transId: record.transId,
      });
    }
    return { response, creditedOrderId: order && applied ? order.id : null };
  });
}

export type BankhubWebhookMessageResult =
  | { ok: true; records: BankhubWebhookRecordResponse[]; creditedOrderIds: number[] }
  | { ok: false; reason: "msg_id_reused" };

/**
 * Applies a whole delivery atomically. The webhook signature only covers `msgId`, so a captured
 * header could be replayed with forged records: once a msgId has been recorded, it may only be
 * redelivered with exactly the same set of transIds (JETPAY retries), never with different ones.
 */
export async function processBankhubWebhookMessage(
  db: Database,
  records: BankhubWebhookRecord[],
  msgId: string,
  now = new Date(),
): Promise<BankhubWebhookMessageResult> {
  return db.transaction(async (tx) => {
    const stored = await tx
      .select({ transId: paymentTransactions.transId })
      .from(paymentTransactions)
      .where(eq(paymentTransactions.webhookMsgId, msgId));
    if (stored.length > 0) {
      const incoming = new Set(records.map((record) => record.transId));
      const storedIds = new Set(stored.map((row) => row.transId));
      const same =
        incoming.size === storedIds.size && [...incoming].every((id) => storedIds.has(id));
      if (!same) {
        bankhubLogger.warn({
          event: "bankhub.webhook.msg_id_reused",
          msgId,
          storedCount: storedIds.size,
        });
        return { ok: false as const, reason: "msg_id_reused" as const };
      }
    }
    const responses: BankhubWebhookRecordResponse[] = [];
    const creditedOrderIds = new Set<number>();
    for (const record of records) {
      const applied = await applyBankhubWebhookRecord(tx, record, msgId, now);
      responses.push(applied.response);
      if (applied.creditedOrderId !== null) creditedOrderIds.add(applied.creditedOrderId);
    }
    return { ok: true as const, records: responses, creditedOrderIds: [...creditedOrderIds] };
  });
}

export async function listOrderPaymentTransactions(db: Database, orderId: number) {
  return db
    .select()
    .from(paymentTransactions)
    .where(eq(paymentTransactions.orderId, orderId))
    .orderBy(desc(paymentTransactions.createdAt));
}

export async function listUnmatchedPaymentTransactions(db: Database) {
  return db
    .select()
    .from(paymentTransactions)
    .where(
      and(eq(paymentTransactions.matchStatus, "unmatched"), isNull(paymentTransactions.orderId)),
    )
    .orderBy(desc(paymentTransactions.createdAt), desc(paymentTransactions.id));
}

export type AssignTransactionResult =
  | { ok: true; order: OrderRow }
  | { ok: false; reason: "transaction_not_found" | "order_not_found" | "already_matched" };

/**
 * Credits an unmatched BankHub transfer to an order chosen by an admin. The compare-and-set on
 * `order_id IS NULL` makes concurrent or repeated assignments credit the amount exactly once.
 */
export async function assignUnmatchedTransaction(
  db: Database,
  transactionId: number,
  orderNumber: string,
  now = new Date(),
): Promise<AssignTransactionResult> {
  return db.transaction(async (tx) => {
    const [transaction] = await tx
      .select({ id: paymentTransactions.id, orderId: paymentTransactions.orderId })
      .from(paymentTransactions)
      .where(eq(paymentTransactions.id, transactionId))
      .limit(1);
    if (!transaction) return { ok: false as const, reason: "transaction_not_found" as const };

    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.orderNumber, orderNumber))
      .limit(1)
      .for("update");
    if (!order) return { ok: false as const, reason: "order_not_found" as const };

    const claimed = await tx
      .update(paymentTransactions)
      .set({ orderId: order.id, matchStatus: "matched" })
      .where(
        and(
          eq(paymentTransactions.id, transactionId),
          isNull(paymentTransactions.orderId),
          eq(paymentTransactions.matchStatus, "unmatched"),
        ),
      )
      .returning({ amount: paymentTransactions.amount, transId: paymentTransactions.transId });
    if (!claimed[0]) return { ok: false as const, reason: "already_matched" as const };

    const applied = applyIncomingPayment(order, claimed[0].amount, now);
    await tx.update(orders).set(applied).where(eq(orders.id, order.id));
    bankhubLogger.info({
      event: "bankhub.transaction.assigned",
      transactionId,
      transId: claimed[0].transId,
      orderId: order.id,
      orderNumber: order.orderNumber,
      amount: claimed[0].amount,
      paidBefore: order.paidAmount,
      paidAfter: applied.paidAmount,
      paymentStatusAfter: applied.paymentStatus,
    });
    return { ok: true as const, order: { ...order, ...applied } };
  });
}
