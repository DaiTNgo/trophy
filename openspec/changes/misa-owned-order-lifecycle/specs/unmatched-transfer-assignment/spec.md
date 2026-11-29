## ADDED Requirements

### Requirement: Admins can list unmatched transfers
The system SHALL provide `GET /api/admin/payment-transactions?matchStatus=unmatched` returning BankHub transactions with no linked order, newest first, each with `id`, `transId`, `amount`, `description`, `transTime`, and `createdAt`. The route SHALL require an admin session.

#### Scenario: Unmatched transfers are listed
- **WHEN** an admin requests the unmatched list and two unmatched transfers exist
- **THEN** the response is 200 with both transactions, the most recent first

#### Scenario: Matched transfers are excluded
- **WHEN** an admin requests the unmatched list and a transfer is already linked to order 1001
- **THEN** that transfer is not in the response

#### Scenario: Anonymous request is rejected
- **WHEN** a request without an admin session calls the unmatched list
- **THEN** the response is 401

### Requirement: Admins can assign an unmatched transfer to an order
The system SHALL provide `POST /api/admin/payment-transactions/:id/assign` with body `{ orderNumber }`. On success it SHALL link the transaction to the order, set its `matchStatus` to `matched`, credit its amount to the order's `paidAmount` using the same rules as a webhook match, and return the order's payment summary (`orderNumber`, `paymentStatus`, `paidAmount`, `totalAmount`).

#### Scenario: Assigning completes the payment
- **WHEN** an admin assigns an unmatched transfer of 500,000 VND to order 1001 with total 500,000 VND and `paidAmount` 0
- **THEN** the response is 200, order 1001 has `paidAmount` 500,000 and `paymentStatus` `paid`, and the transaction shows `matchStatus` `matched` for order 1001

#### Scenario: Assigned payment is pushed to MISA
- **WHEN** a transfer is assigned to an order that has a synced MISA SaleOrder
- **THEN** the order becomes due for the MISA payment push because `paidAmount` exceeds `misaPaymentSyncedAmount`

#### Scenario: A transfer can be credited only once
- **WHEN** an admin assigns a transaction that is already matched to an order
- **THEN** the response is 409 and no order's `paidAmount` changes

#### Scenario: Concurrent assignment credits once
- **WHEN** two assign requests for the same unmatched transaction run at the same time
- **THEN** exactly one succeeds with 200, the other receives 409, and the amount is credited once

#### Scenario: Unknown order or transaction
- **WHEN** an admin assigns to order number `9999` that does not exist, or uses a transaction id that does not exist
- **THEN** the response is 404 and nothing changes

#### Scenario: Invalid body
- **WHEN** the body has an empty `orderNumber`
- **THEN** the response is 400 and nothing changes
