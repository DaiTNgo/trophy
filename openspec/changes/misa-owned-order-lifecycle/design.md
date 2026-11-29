## Context

Current order flow (verified in code, 2026-11-29):

- `POST /api/storefront/orders` inserts the order with `status=pending`, `paymentStatus=pending`, `fulfillmentStatus=unfulfilled`, initializes BankHub (VietQR) for `bank_transfer`, then creates a MISA SaleOrder (`misaSyncStatus` synced/failed, cron retry every 15 minutes).
- The Jetpay BankHub webhook stores every transfer in `payment_transactions` with `matchStatus` `matched | unmatched | order_not_payable`. A matched transfer adds to `paidAmount`; the order becomes `paid` once `paidAmount >= totalAmount`.
- `processMisaPaymentSyncs` (cron + webhook) pushes `pay_status` / `total_receipted_amount` to MISA for orders whose `paidAmount > misaPaymentSyncedAmount`, retrying up to 10 times, after which it stops silently.
- Admin `PATCH /:orderNumber/status` writes any `paymentStatus` / `fulfillmentStatus` value without guards and without changing `paidAmount`, so MISA never learns about it.
- `POST /:orderNumber/misa/check` (called when an admin opens an order) only checks that the SaleOrder still exists, using `GET /SaleOrders/id?ids=`.
- The MISA SaleOrder exposes text-label states (AMIS CRM OpenAPI, "Thêm mới đơn hàng"):
  - `status`: Chưa thực hiện, Đang thực hiện, Đã thực hiện, Đã hủy bỏ, Đã giao đủ hàng
  - `revenue_status`: Bản nháp, Đề nghị ghi, Đã ghi, Từ chối ghi
  - `pay_status`: Chưa thanh toán, Đã thanh toán một phần, Đã thanh toán
  - `delivery_status`: Chưa giao hàng, Đang giao hàng, Đã giao hàng

The repo is in dev mode: no migrations, no compatibility shims, so the removed columns and values are deleted outright.

## Goals / Non-Goals

**Goals:**
- Trophy's only lifecycle is payment, derived from money actually received.
- Every way money is credited (webhook match, admin assignment) goes through one credit function, so the MISA payment push always follows.
- Admins can see MISA's view of the order and repair payment drift without leaving trophy.

**Non-Goals:**
- Auto-cancelling unpaid orders.
- Pulling MISA states on a schedule (snapshot is refreshed only when an admin opens the order).
- Refunds or negative payments in trophy.
- Redesigning the storefront order lookup (it only loses the removed fields).
- Capturing leads for `contact_required` quotes.
- Changing item `productionStatus` behaviour or purge rules.

## Target flow

```mermaid
sequenceDiagram
    autonumber
    actor S as Shopper
    participant BE as Trophy backend
    participant JP as Jetpay BankHub
    participant MISA as MISA (source of truth)
    actor A as Admin

    S->>BE: POST /orders (bank_transfer only)
    BE->>BE: INSERT order: paymentStatus=pending, paidAmount=0
    BE->>JP: init VietQR (failure does not block checkout)
    BE->>MISA: create SaleOrder (failure → cron retry)
    JP-->>BE: webhook transfer
    alt reference matches an order
        BE->>BE: creditOrderPayment → paid if paidAmount ≥ total
    else unmatched
        BE->>BE: store transaction (orderId=null)
        A->>BE: assign transaction to order
        BE->>BE: creditOrderPayment → paid if paidAmount ≥ total
    end
    BE->>MISA: push payment when paidAmount > misaPaymentSyncedAmount
    A->>BE: open order → misa/check
    BE->>MISA: GET /SaleOrders/id
    MISA-->>BE: status, revenue_status, pay_status
    BE-->>A: snapshot badges, payDrift, cancelledButPaid
    A->>BE: misa/payment/retry (when drift or retries exhausted)
    Note over A,MISA: cancel / refund / delivery / revenue recording happen in MISA
```

## Decisions

### D1. `paymentStatus` is derived, not edited
`paymentStatus ∈ {pending, paid}`, written only by the shared credit helper: `paid` when `paidAmount >= totalAmount`, never back to `pending`. The admin status PATCH route, its client function and UI controls are deleted.
*Alternative*: keep the PATCH with a transition table. Rejected: with MISA owning everything except money, the only legal transition is `pending → paid`, and it must carry an amount to reach MISA.

### D2. One credit helper for webhook and assignment
Extract from `bankhub-payments.ts` a `creditOrderPayment(tx, order, transaction)` that updates `paidAmount`, `paymentStatus`, `paidAt`, and links the transaction (`orderId`, `matchStatus='matched'`) inside one DB transaction. The webhook path and the new assignment route both call it, then trigger `processMisaPaymentSyncs` best-effort.
*Alternative*: free-form "manual payment" with typed amount. Rejected in grilling (Q13): amounts come from the bank record, and a transaction can be credited only once.

### D3. Payable rule simplifies; `order_not_payable` disappears
With `cancelled` / `refunded` / `failed` gone, every order is payable (including already-`paid` orders; the surplus shows as `overpaidAmount` and is handled in MISA). The webhook therefore records only `matched` (order found) or `unmatched` (no order for the reference). `order_not_payable` is removed from code and tests.

### D4. Assignment is an atomic compare-and-set
`POST /api/admin/payment-transactions/:id/assign { orderNumber }` updates the transaction `WHERE id = :id AND order_id IS NULL AND match_status = 'unmatched'`; zero affected rows → `409`. This prevents double crediting under concurrent clicks. `GET /api/admin/payment-transactions?matchStatus=unmatched` lists candidates (newest first, with amount, description, transTime) so admins can match on the transfer note. Both routes use Hono RPC with typed `c.json(payload, status)` responses.

### D5. MISA snapshot columns on `orders`
Add `misaOrderStatus`, `misaRevenueStatus`, `misaPayStatus` (text, nullable, raw MISA labels) and `misaStatusCheckedAt` (timestamp). `checkMisaSaleOrderById` is extended to return these fields from the same `GET /SaleOrders/id` response; `misa/check` persists them alongside the existing presence result. Labels are stored verbatim (no enum mapping) because MISA returns Vietnamese text and may add values; the admin renders unknown labels as a neutral badge.
*Alternative*: read live without storing (Q15 option b). Rejected: the order list needs to show and filter by them.

### D6. Drift and conflict are computed at serialization
- `misa.payDrift = misaPayStatus != null && misaPayStatus !== resolveMisaPayStatus(paidAmount, totalAmount)` (reuses the existing mapping in `lib/misa.ts`, so partial payments compare correctly).
- `misa.cancelledButPaid = misaOrderStatus === 'Đã hủy bỏ' && paidAmount > 0`.
No stored flags: they would go stale whenever `paidAmount` changes.

### D7. Payment re-push resets the outbox and pushes now
`POST /api/admin/orders/:orderNumber/misa/payment/retry` sets `misaPaymentSyncedAmount = 0`, `misaPaymentAttemptCount = 0`, `misaPaymentNextAttemptAt = null`, then runs the push for that single order (a `processMisaPaymentSyncForOrder(env, orderId)` extracted from the batch loop) and returns the updated detail. Resetting the synced amount also covers drift caused by someone editing the SaleOrder in MISA, where `paidAmount` already equals the synced amount. Requires a synced SaleOrder (`409` otherwise) and a configured MISA (`503`).

### D8. Roles
Follow existing order routes: list/assign/retry are available to any authenticated admin (day-to-day operators reconcile payments); MISA connect/disconnect and purge stay super-admin.

### D9. COD removal
Checkout validation picklist becomes `["bank_transfer"]`; the `PaymentMethod` type, storefront type and the COD label in `PaymentInstructions` are removed. `orders.paymentMethod` column stays (always `bank_transfer`) to avoid widening the change; it can be dropped later.

## Risks / Trade-offs

- [Admin assigns a transfer to the wrong order] → No undo route in this change; the confirm dialog shows the order total, current paid amount and transfer amount/description before assigning. Correction is done in MISA and by a developer in DB. See Open Questions.
- [Snapshot is stale for orders nobody opened] → Badge shows "checked at" time; the list labels an empty snapshot as "not checked". Scheduled refresh is a non-goal.
- [MISA rejects payment push on a cancelled SaleOrder] → The error lands in `misaPaymentLastError` and the conflict badge is visible; accounting resolves it in MISA (accepted in grilling Q9).
- [Dropping columns loses existing `status` / `fulfillment_status` data] → Dev mode; values were never meaningful (status always `pending`, fulfillment not synced).
- [Re-push with `misaPaymentSyncedAmount = 0` re-sends the full amount] → The MISA call is idempotent (it sets absolute `total_receipted_amount`, not a delta).

## Migration Plan

1. Update `schema.ts`, run `pnpm --filter backend db:push` locally (no migration files, per repo rules).
2. Ship backend, admin and storefront together (removed response fields would break older admin/storefront builds).
3. Rollback = redeploy previous images; the dropped columns are not restored automatically, so take a DB snapshot before `db:push` on the VPS.

## Open Questions

- Should a mistaken assignment be reversible from the admin (unassign → subtract `paidAmount`)? Default in this change: no; MISA only receives increases.
- Should assign/retry be restricted to `super-admin` instead of any admin? Default: any admin (D8).
