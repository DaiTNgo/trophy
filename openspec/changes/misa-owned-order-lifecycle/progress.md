# Progress — misa-owned-order-lifecycle

Status: implemented, all tasks in `tasks.md` checked (2026-11-29). Not committed.

## What changed

- **Schema** (`apps/backend/src/db/schema.ts`): dropped `orders.status`, `orders.fulfillment_status`; added `misa_order_status`, `misa_revenue_status`, `misa_pay_status`, `misa_status_checked_at`. Local DB updated with a direct `ALTER TABLE` because `drizzle-kit push` needs a TTY for the rename/create prompt.
- **Payment state**: `paymentStatus` is `pending | paid`, derived in `applyIncomingPayment` (`lib/bankhub-payments.ts`). `isOrderPayable` / `order_not_payable` removed; every transfer for an existing order is credited. Admin `PATCH /orders/:orderNumber/status` removed. Purge eligibility is now "pending and `paidAmount` 0".
- **Unmatched transfers**: `GET /api/admin/payment-transactions?matchStatus=unmatched`, `POST /api/admin/payment-transactions/:id/assign` (`routes/admin/payment-transactions.ts`), service `assignUnmatchedTransaction` with compare-and-set on `order_id IS NULL`. The route uses `hono/validator` so the admin Hono RPC client gets typed `json`/`query`.
- **MISA snapshot**: `checkMisaSaleOrderById` returns `status` / `revenue_status` / `pay_status`; `misa/check` stores them; admin detail `misa` gains `orderStatus`, `revenueStatus`, `payStatus`, `statusCheckedAt`, `payDrift`, `cancelledButPaid`; list gains `misaOrderStatus`, `misaRevenueStatus`, `paidAmount`.
- **Payment re-push**: `POST /api/admin/orders/:orderNumber/misa/payment/retry` resets the push state and calls `processMisaPaymentSyncForOrder` (extracted from `lib/misa-payment-sync.ts`).
- **Admin UI**: status/fulfillment controls removed; MISA badges in header, list columns and filters ("Not checked" for empty snapshots); MISA panel with drift and cancelled-but-paid alerts and a "Push payment to MISA again" button; new `/unmatched-transfers` screen (sidebar child of Orders) with an assign dialog that previews paid/overpaid amounts.
- **Storefront**: `cash_on_delivery` removed from types, `PaymentInstructions` and locales; order lookup no longer renders the removed order status.

## Verification evidence

- `pnpm --filter backend test`: 69 files, 596 tests passed (after the admin route tests were added: +7 payment-transaction route tests, +10 MISA snapshot/drift/retry/purge tests, +5 service tests, +2 MISA client tests, +1 COD test).
- `pnpm --filter backend check` / `build`: pass.
- `pnpm --filter admin build`, `pnpm --filter router-cf typecheck` / `build`: pass.
- `./init.sh`: exit 0.
- Browser (local admin on 5174 + backend on 8787, user's running dev servers): order list shows MISA columns; detail shows payment section without manual status actions; temporary unmatched transfer assigned to test order #1 via the UI → DB showed `paid_amount 2376000`, `payment_status paid`, transaction `matched`; repeated assign returned 409; temporary snapshot (`Đã hủy bỏ` / `Chưa thanh toán`) rendered both alerts. All temporary rows were reverted afterwards.

## Residual risks

- Concurrent-assignment safety is covered by a fake-DB test of the compare-and-set path, not by a real Postgres race test.
- "Push payment to MISA again" and the live snapshot read were not exercised against real MISA (no MISA credentials locally); covered by route tests with a mocked MISA client.
- `drizzle-kit push` also reports unrelated pending primary-key changes on `product_customizations` and `product_variant_customization_media`; left untouched.
- Deploy: the VPS `db:push` drops `status` / `fulfillment_status`; take a DB snapshot first.
