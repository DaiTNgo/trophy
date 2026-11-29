## 1. Schema

- [x] 1.1 In `apps/backend/src/db/schema.ts`, drop `orders.status` and `orders.fulfillmentStatus`; narrow the `paymentStatus` comment to `'pending' | 'paid'`; narrow `paymentTransactions.matchStatus` comment to `'matched' | 'unmatched'`
- [x] 1.2 Add `misaOrderStatus`, `misaRevenueStatus`, `misaPayStatus` (nullable text) and `misaStatusCheckedAt` (nullable timestamptz) to `orders`
- [x] 1.3 Run `pnpm --filter backend db:push` against the local Docker DB and `pnpm --filter backend check`

## 2. Payment state core (order-payment-state)

- [x] 2.1 Extract `creditOrderPayment(tx, order, transaction)` in `lib/bankhub-payments.ts` (update `paidAmount`, derive `paymentStatus`/`paidAt`, link transaction as `matched`) and use it from the webhook path
- [x] 2.2 Remove `isOrderPayable` / `order_not_payable`: a transfer for an existing order is always `matched`, unknown reference → `unmatched`
- [x] 2.3 Remove `PATCH /:orderNumber/status`, `orderStatusUpdateSchema`, `hasStatusUpdate` from `routes/admin/orders.ts`; drop `status`/`fulfillmentStatus` from admin list and detail serializers
- [x] 2.4 In `routes/storefront/orders.ts` and `routes/storefront/payments.ts`: payment method picklist `["bank_transfer"]`, remove `OrderStatus`/`FulfillmentStatus` types and the removed fields from create/lookup responses; simplify payable checks to "order exists"
- [x] 2.5 Update tests (`bankhub-payments.test.ts`, `routes/admin/orders.test.ts`, `orders-bankhub.test.ts`, storefront `orders.test.ts`) for the spec scenarios: partial/complete/overpaid credit, status PATCH 404, COD 422, paid-order transfer still matched, unknown reference unmatched

## 3. Unmatched transfer assignment

- [x] 3.1 Add an admin `paymentTransactionsRoute` (mounted under `/api/admin/payment-transactions`, exported for Hono RPC): `GET /?matchStatus=unmatched` newest first
- [x] 3.2 Add `POST /:id/assign { orderNumber }` with atomic `UPDATE … WHERE order_id IS NULL AND match_status='unmatched'` + `creditOrderPayment` in one transaction; 404 unknown order/transaction, 409 already matched, 400 invalid body; trigger `processMisaPaymentSyncs` best-effort after commit
- [x] 3.3 API contract tests via `app.request(...)`: list contents/order/exclusion, 401 without session, assign success makes order paid, 409 double assign, concurrent assign credits once, 404s, 400

## 4. MISA status snapshot, drift, re-push

- [x] 4.1 Extend `checkMisaSaleOrderById` in `lib/misa.ts` to return `status`, `revenue_status`, `pay_status` of the found SaleOrder (unit test with a recorded MISA response shape)
- [x] 4.2 In `misa/check`, persist the snapshot + `misaStatusCheckedAt` when found; keep previous snapshot on non-404 errors; extend `serializeMisaStatus` with `orderStatus`, `revenueStatus`, `payStatus`, `statusCheckedAt`, `payDrift` (via `resolveMisaPayStatus`), `cancelledButPaid`
- [x] 4.3 Add `misaOrderStatus` / `misaRevenueStatus` to the admin order list response
- [x] 4.4 Extract `processMisaPaymentSyncForOrder(env, orderId)` from `lib/misa-payment-sync.ts`; add `POST /:orderNumber/misa/payment/retry` (reset synced amount/attempts/next attempt, push now; 409 no SaleOrder, 503 not configured)
- [x] 4.5 Contract tests for snapshot stored/kept/unknown label/not synced, list fields, drift true/false, cancelledButPaid, retry success/failure/409/503
- [x] 4.6 Run `pnpm --filter backend test`, `check`, `build`

## 5. Admin UI

- [x] 5.1 `lib/orders-client.ts` + `types.ts`: remove `updateAdminOrderStatus`, `AdminOrderStatusUpdate`, `status`/`fulfillmentStatus`; add typed RPC clients for unmatched list, assign, payment retry; add MISA snapshot fields
- [x] 5.2 `pages/orders-list.tsx`: remove status/fulfillment filters and columns and CSV columns; add "Trạng thái MISA" and "Ghi doanh số" columns + multi-select filters ("Chưa kiểm tra" for null)
- [x] 5.3 `pages/order-detail/*`: remove status-changing actions from header/sections and `use-order-detail.ts`; show MISA `status` badge (primary) and `revenue_status` badge (secondary) with checked-at time; show pay-drift warning and red "Đã hủy bỏ bên MISA nhưng đã nhận tiền" alert; add "Đẩy lại thanh toán sang MISA" button
- [x] 5.4 New "Giao dịch chưa khớp" screen (route in `App.tsx`, sidebar entry under Orders) listing unmatched transfers with an assign dialog (order number input, shows order total, paid amount and transfer amount/description before confirming)
- [x] 5.5 `pnpm --filter admin build`; verify in the browser against the local backend: list filters, detail badges, assign flow, retry button

## 6. Storefront

- [x] 6.1 `app/lib/api.ts`: drop `cash_on_delivery`, `status`, `fulfillmentStatus` from types; remove COD label in `PaymentInstructions.tsx`; drop removed fields from `order-lookup.tsx` rendering only
- [x] 6.2 `pnpm --filter router-cf typecheck` and `build`

## 7. Wrap-up

- [x] 7.1 Run `./init.sh`; record evidence in this change's `progress.md` and `session-handoff.md`
- [x] 7.2 Update the order-flow Mermaid diagrams in this change's `design.md` to the final to-be flow
