import { Hono } from "hono";
import { validator } from "hono/validator";
import * as v from "valibot";
import { getDb } from "../../db/client";
import {
  assignUnmatchedTransaction,
  listUnmatchedPaymentTransactions,
} from "../../lib/bankhub-payments";
import type { AppEnv } from "../../lib/env";
import { logger } from "../../lib/logger";
import { pushMisaPaymentsForOrders } from "../../lib/misa-payment-sync";
import { parseParams } from "../../lib/validation";

const listQuerySchema = v.object({
  matchStatus: v.optional(v.picklist(["unmatched"]), "unmatched"),
});

const transactionParamsSchema = v.object({
  id: v.pipe(
    v.string(),
    v.transform((input) => Number(input)),
    v.number(),
    v.integer(),
    v.minValue(1),
  ),
});

const assignBodySchema = v.object({
  orderNumber: v.pipe(
    v.string(),
    v.trim(),
    v.minLength(1, "Order number is required"),
    v.maxLength(255),
  ),
});

const ASSIGN_ERRORS = {
  transaction_not_found: { status: 404, error: "Payment transaction not found" },
  order_not_found: { status: 404, error: "Order not found" },
  already_matched: { status: 409, error: "Payment transaction is already assigned to an order" },
} as const;

/** BankHub transfers that no order claimed, and the admin action that credits one to an order. */
export const adminPaymentTransactionsRoute = new Hono<AppEnv>()
  .get(
    "/",
    validator("query", (query, c) => {
      const parsed = v.safeParse(listQuerySchema, query);
      if (!parsed.success) return c.json({ error: "Invalid matchStatus filter" }, 400);
      return parsed.output;
    }),
    async (c) => {
      const rows = await listUnmatchedPaymentTransactions(getDb(c.env));
      return c.json(
        {
          transactions: rows.map((row) => ({
            id: row.id,
            transId: row.transId,
            bankTransId: row.bankTransId,
            orderRef: row.orderRef,
            amount: row.amount,
            description: row.description,
            transTime: row.transTime?.toISOString() ?? null,
            createdAt: row.createdAt.toISOString(),
          })),
        },
        200,
      );
    },
  )
  .post(
    "/:id/assign",
    validator("json", (body, c) => {
      const parsed = v.safeParse(assignBodySchema, body);
      if (!parsed.success) {
        return c.json(
          { error: "Validation failed", issues: parsed.issues.map((issue) => issue.message) },
          400,
        );
      }
      return parsed.output;
    }),
    async (c) => {
      const params = parseParams(c, transactionParamsSchema);
      if (!params.success) return params.response;
      const { orderNumber } = c.req.valid("json");

      const result = await assignUnmatchedTransaction(getDb(c.env), params.output.id, orderNumber);
      if (!result.ok) {
        const failure = ASSIGN_ERRORS[result.reason];
        return c.json({ error: failure.error }, failure.status);
      }

      // Push this order's newly credited amount to MISA; never fail the assignment over it.
      try {
        await pushMisaPaymentsForOrders(c.env, [result.order.id]);
      } catch (error) {
        logger.error({
          event: "misa.payment.trigger_failed",
          orderId: result.order.id,
          err: error,
        });
      }

      return c.json(
        {
          order: {
            orderNumber: result.order.orderNumber,
            paymentStatus: result.order.paymentStatus,
            paidAmount: result.order.paidAmount,
            totalAmount: result.order.totalAmount,
          },
        },
        200,
      );
    },
  );
