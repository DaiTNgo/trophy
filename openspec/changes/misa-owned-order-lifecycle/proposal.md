## Why

Trophy is the bridge between the storefront and MISA AMIS CRM, and MISA owns the order lifecycle (execution, cancellation, delivery, revenue recording). Trophy still carries its own `order.status` (stuck at `pending` forever, nothing ever sets `confirmed`/`cancelled`), a `fulfillmentStatus` that never reaches MISA, and a free-form admin `PATCH /status` that can flip `paymentStatus` to any value without touching `paidAmount`. Because the MISA payment push only fires when `paidAmount` grows, any payment an admin records by hand never reaches MISA. Admins also cannot see what MISA did with an order (e.g. cancelled it) or notice when MISA's payment state drifted from trophy's.

## What Changes

- Trophy keeps only payment data as its own state: `paymentStatus` becomes `pending | paid`, derived solely from `paidAmount >= totalAmount`. No other path sets it.
- **BREAKING** Remove `orders.status` and `orders.fulfillmentStatus` (schema, backend serializers, admin UI, admin list filters, storefront API types).
- **BREAKING** Remove `PATCH /api/admin/orders/:orderNumber/status` and the admin controls that call it.
- **BREAKING** Remove the `failed`, `refunded`, `cancelled` payment statuses and the `order_not_payable` match status; refunds, overpayment handling and cancellation happen in MISA.
- **BREAKING** Remove `cash_on_delivery`: checkout accepts `bank_transfer` only.
- New: admins can list BankHub transactions that did not match an order and assign one to an order; the assigned amount is added to `paidAmount` through the same path as a matched webhook, so the existing MISA payment push picks it up.
- New: when an admin opens an order (the existing `misa/check` call), trophy reads the MISA SaleOrder and stores a snapshot of `status`, `revenue_status` and `pay_status`. The admin detail shows them as badges, the order list shows and filters by them.
- New: the admin detail flags payment drift (MISA `pay_status` differs from what trophy's `paidAmount` implies) and a "MISA cancelled but trophy paid" conflict, and offers a "push payment to MISA again" action that resets the payment retry state and pushes immediately.
- Unchanged: no auto-cancel of unpaid orders; item `productionStatus` stays internal (print-file review only); super-admin purge keeps deleting the MISA SaleOrder; `contact_required` quotes still create no order and no lead (hotline handles them); storefront order lookup is not redesigned.

## Capabilities

### New Capabilities
- `order-payment-state`: trophy's own order state is limited to bank-transfer payment data; `paymentStatus` is derived from `paidAmount`, with no manual status edits and no order/fulfillment lifecycle in trophy.
- `unmatched-transfer-assignment`: admins see unmatched BankHub transfers and assign them to an order, crediting `paidAmount` exactly once.
- `misa-order-status-snapshot`: trophy snapshots MISA SaleOrder `status` / `revenue_status` / `pay_status` on admin order check, surfaces drift and conflicts, and lets admins re-push the payment to MISA.

### Modified Capabilities
<!-- No base specs exist under openspec/specs/. -->

## Impact

- **Backend**: `apps/backend/src/db/schema.ts` (drop `status`, `fulfillment_status`; add MISA snapshot columns; applied with `db:push`, no migration), `routes/admin/orders.ts` (drop status PATCH, extend `misa/check`, add payment retry), new admin routes for unmatched transactions, `routes/storefront/orders.ts` + `routes/storefront/payments.ts` (COD removal, response shapes), `lib/bankhub-payments.ts` (payable rule, shared credit helper), `lib/misa.ts` (read SaleOrder status fields), `lib/misa-payment-sync.ts` (single-order push). Tests: `orders.test.ts`, `orders-bankhub.test.ts`, `bankhub-payments.test.ts`, storefront `orders.test.ts`.
- **Admin**: `lib/orders-client.ts`, `types.ts`, `pages/orders-list.tsx` (filters/columns), `pages/order-detail/*` (header actions, status badges, BankHub section, MISA panel), new unmatched-transfers screen.
- **Storefront**: `lib/api.ts` types, `components/checkout/PaymentInstructions.tsx` (COD label), `routes/order-lookup.tsx` (drop removed fields only).
- **Contracts**: admin order list/detail JSON, storefront order create/lookup JSON. Cross-app change across backend, admin and storefront.
