## ADDED Requirements

### Requirement: Payment status is derived from the paid amount
The system SHALL store an order's `paymentStatus` as either `pending` or `paid`. The system SHALL set it to `paid` exactly when the order's `paidAmount` is greater than or equal to its `totalAmount`, and SHALL NOT move a `paid` order back to `pending`.

#### Scenario: New order starts unpaid
- **WHEN** a shopper places an order with total 500,000 VND
- **THEN** the order has `paymentStatus` `pending` and `paidAmount` 0

#### Scenario: Partial transfer keeps the order pending
- **WHEN** a matched transfer of 200,000 VND is credited to an order with total 500,000 VND
- **THEN** the order has `paidAmount` 200,000 and `paymentStatus` `pending`

#### Scenario: Reaching the total marks the order paid
- **WHEN** a second matched transfer of 300,000 VND is credited to that order
- **THEN** the order has `paidAmount` 500,000, `paymentStatus` `paid`, and `paidAt` set to the crediting time

#### Scenario: Overpayment stays paid and is reported
- **WHEN** a transfer of 100,000 VND is credited to an order that is already `paid` with total 500,000 VND
- **THEN** the order stays `paid`, `paidAmount` is 600,000, and the admin order detail reports `overpaidAmount` 100,000

### Requirement: Admins cannot edit order statuses directly
The system SHALL NOT expose any admin endpoint that sets `paymentStatus` without crediting money. The route `PATCH /api/admin/orders/:orderNumber/status` SHALL NOT exist.

#### Scenario: Status patch route is gone
- **WHEN** an authenticated admin sends `PATCH /api/admin/orders/1001/status` with `{ "paymentStatus": "paid" }`
- **THEN** the response is 404 and the order's `paymentStatus` and `paidAmount` are unchanged

### Requirement: Trophy keeps no order or fulfillment lifecycle
Admin order list and detail responses and the storefront order lookup response SHALL NOT include `status` or `fulfillmentStatus` fields; the order lifecycle is owned by MISA.

#### Scenario: Admin order detail has payment state only
- **WHEN** an admin fetches `GET /api/admin/orders/1001`
- **THEN** the order JSON contains `paymentStatus`, `payment.paidAmount` and `totals.totalAmount`, and contains neither `status` nor `fulfillmentStatus`

### Requirement: Checkout accepts bank transfer only
The storefront order endpoint SHALL accept only `bank_transfer` as the payment method.

#### Scenario: Cash on delivery is rejected
- **WHEN** a client sends `POST /api/storefront/orders` with `payment.method` `cash_on_delivery`
- **THEN** the response is 400 `Validation failed`, and no order is created

#### Scenario: Bank transfer is accepted
- **WHEN** a client sends a valid order with `payment.method` `bank_transfer`
- **THEN** the response is 201 with `paymentStatus` `pending`

### Requirement: Every transfer for an existing order is credited
A BankHub transfer whose reference resolves to an existing order SHALL be recorded as `matched` and credited, regardless of the order's current payment status. A transfer whose reference resolves to no order SHALL be recorded as `unmatched` with no order link.

#### Scenario: Transfer to an unknown order reference
- **WHEN** the BankHub webhook delivers a transfer whose order reference matches no order
- **THEN** a payment transaction is stored with `matchStatus` `unmatched` and `orderId` null, and no order is changed

#### Scenario: Transfer to a paid order is still credited
- **WHEN** the webhook delivers a transfer referencing an order that is already `paid`
- **THEN** the transaction is stored as `matched` and its amount is added to that order's `paidAmount`
