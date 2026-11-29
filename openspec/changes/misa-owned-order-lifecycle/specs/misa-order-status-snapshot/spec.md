## ADDED Requirements

### Requirement: MISA order states are snapshotted on admin check
When `POST /api/admin/orders/:orderNumber/misa/check` finds the order's MISA SaleOrder, the system SHALL store the SaleOrder's `status`, `revenue_status` and `pay_status` labels verbatim on the order together with the check time, and return them in the `misa` object as `orderStatus`, `revenueStatus`, `payStatus` and `statusCheckedAt`.

#### Scenario: Snapshot is stored from MISA
- **WHEN** an admin opens order 1001 and MISA returns `status` "Đang thực hiện", `revenue_status` "Đề nghị ghi", `pay_status` "Đã thanh toán"
- **THEN** the response `misa` object has `orderStatus` "Đang thực hiện", `revenueStatus` "Đề nghị ghi", `payStatus` "Đã thanh toán", and a non-null `statusCheckedAt`

#### Scenario: Unknown labels are kept as-is
- **WHEN** MISA returns a `status` label not in the documented list
- **THEN** the label is stored and returned unchanged

#### Scenario: Failed check keeps the previous snapshot
- **WHEN** the MISA request fails with a non-404 error
- **THEN** the previously stored snapshot values and `statusCheckedAt` are unchanged and `misa.lastError` describes the failure

#### Scenario: Order not synced to MISA
- **WHEN** an admin checks an order whose `misaSyncStatus` is `failed` and has no SaleOrder id
- **THEN** MISA is not called and the snapshot fields are null

### Requirement: Order list exposes MISA states
`GET /api/admin/orders` SHALL include `misaOrderStatus` and `misaRevenueStatus` for each order, and the admin order list SHALL let operators filter by those values, treating a missing snapshot as "Chưa kiểm tra".

#### Scenario: List carries the snapshot
- **WHEN** order 1001 has snapshot `status` "Đã hủy bỏ" and order 1002 has never been checked
- **THEN** the list returns `misaOrderStatus` "Đã hủy bỏ" for 1001 and null for 1002

### Requirement: Payment drift and cancellation conflicts are flagged
The admin order detail `misa` object SHALL include `payDrift`, true when a stored `payStatus` differs from the MISA pay status implied by trophy's `paidAmount` and `totalAmount` (0 → "Chưa thanh toán", below total → "Đã thanh toán một phần", at or above total → "Đã thanh toán"), and `cancelledButPaid`, true when the stored `orderStatus` is "Đã hủy bỏ" and `paidAmount` is greater than 0.

#### Scenario: MISA missed a payment
- **WHEN** order 1001 has `paidAmount` 500,000 of total 500,000 and stored `payStatus` "Chưa thanh toán"
- **THEN** `payDrift` is true

#### Scenario: Partial payment in sync
- **WHEN** order 1001 has `paidAmount` 200,000 of total 500,000 and stored `payStatus` "Đã thanh toán một phần"
- **THEN** `payDrift` is false

#### Scenario: Money received for a cancelled MISA order
- **WHEN** stored `orderStatus` is "Đã hủy bỏ" and `paidAmount` is 500,000
- **THEN** `cancelledButPaid` is true

### Requirement: Admins can push the payment to MISA again
The system SHALL provide `POST /api/admin/orders/:orderNumber/misa/payment/retry`, which resets the order's MISA payment push state (synced amount, attempt count, next attempt) and immediately pushes the current `paidAmount` to the SaleOrder, returning the updated admin order detail.

#### Scenario: Retry after retries were exhausted
- **WHEN** an order with `misaPaymentAttemptCount` 10 and a synced SaleOrder is retried and MISA accepts the update
- **THEN** the response is 200, `misaPaymentSyncedAmount` equals `paidAmount`, the attempt count is 0, and `misaPaymentLastError` is null

#### Scenario: Retry fails again
- **WHEN** MISA rejects the pushed payment
- **THEN** the response is 200 with the order detail showing attempt count 1, a scheduled next attempt, and the MISA error in `misaPaymentLastError`

#### Scenario: Order without a SaleOrder
- **WHEN** the order has no synced MISA SaleOrder
- **THEN** the response is 409 and nothing is reset

#### Scenario: MISA not configured
- **WHEN** MISA credentials are not configured
- **THEN** the response is 503
