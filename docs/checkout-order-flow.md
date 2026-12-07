# Checkout: storefront → backend → Jetpay → MISA

Order reference format: `DPT<order number>` (e.g. `DPT123`). `orderNumber` equals the order's DB id.
The same reference is the Jetpay `orderId`, the MISA `sale_order_no` and the `MA THANH TOAN` line in the
MISA SaleOrder description. Webhooks for orders created before the change may still carry `PT<n>`; they are
still matched.

## 1. Place order

```mermaid
sequenceDiagram
    autonumber
    actor Shopper
    participant SF as Storefront
    participant BE as Backend (POST /api/storefront/orders)
    participant DB as PostgreSQL
    participant JP as Jetpay (BankHub)
    participant MISA

    Shopper->>SF: Click "Đặt hàng"
    SF->>BE: POST /api/storefront/orders (items, customer, address, VAT, payment method, Idempotency-Key)
    BE->>BE: Validate input, recompute price server-side (409 quote_changed if the total moved)
    opt MISA configured and VAT tax code given
        BE->>MISA: Validate customer / VAT tax code (422 for an MST the shopper must fix)
    end
    BE->>DB: TRANSACTION: INSERT order (misaNextAttemptAt = now), orderNumber = id, insert items
    BE->>BE: Copy customization media (failure ignored)

    par bank_transfer: Jetpay
        BE->>JP: POST /orgs/transactions {orderId: "DPT<n>", amount, domainWebsite}
        alt success
            JP-->>BE: bank info, VietQR, order.description (transfer content)
            BE->>DB: bankhubStatus = initialized, paymentDescription = description
        else failure
            BE->>DB: bankhubStatus = failed (shopper can retry on the payment page)
        end
    and MISA configured: SaleOrder
        BE->>DB: Claim the queued order (lease 5 min)
        BE->>MISA: Find existing SaleOrder by "DPT<n>"
        BE->>MISA: Ensure customer / contact
        BE->>MISA: POST /SaleOrders {sale_order_no: "DPT<n>", description: "MA THANH TOAN: DPT<n> ..."}
        alt success
            BE->>DB: misaSyncStatus = synced, misaSaleOrderId / No
        else failure
            BE->>DB: misaSyncStatus = failed, misaNextAttemptAt = backoff (cron retries)
        end
    end
    Note over BE,MISA: The response waits for both, at most 25 s (CHECKOUT_INTEGRATION_WAIT_MS).<br/>Each Jetpay / MISA HTTP call is aborted after 15 s.<br/>MISA failing or timing out never fails checkout: the order is already in our DB<br/>and the cron sweep (processMisaOrderRetries) syncs it later.

    BE-->>SF: 201 order + checkoutAccessToken
    SF-->>Shopper: Payment page (VietQR, transfer content)
```

## 2. Payment instructions retry

```mermaid
sequenceDiagram
    actor Shopper
    participant SF as Storefront
    participant BE as Backend (/payment-instructions)
    participant DB as PostgreSQL
    participant JP as Jetpay

    Shopper->>SF: Open payment page
    SF->>BE: GET /payment-instructions (read-only)
    BE->>DB: Load order
    BE-->>SF: Bank info + transfer content, or bankhubStatus != initialized
    opt bankhubStatus != initialized
        Shopper->>SF: Click retry (cooldown 30 s)
        SF->>BE: POST /payment-instructions/retry
        BE->>JP: POST /orgs/transactions {orderId: "DPT<n>"}
        JP-->>BE: transfer content, VietQR
        BE->>DB: Save paymentDescription
        Note over BE,DB: MISA is not touched: its sale_order_no is "DPT<n>", independent of Jetpay's transfer content
        BE-->>SF: Bank info + transfer content
    end
```

## 3. Payment confirmation (webhook)

```mermaid
sequenceDiagram
    actor Shopper
    participant Bank
    participant JP as Jetpay
    participant BE as Backend (webhook)
    participant DB as PostgreSQL

    Shopper->>Bank: Transfer with content from Jetpay
    Bank-->>JP: Transaction
    JP->>BE: Webhook {msgId, transId, orderId: "DPT<n>", amount}
    BE->>DB: Dedupe by msgId (replay stored response)
    BE->>BE: fromOrderReference: strip "DPT" (also accepts legacy "PT123", "PT-123" and "123")
    BE->>DB: SELECT order WHERE orderNumber = n FOR UPDATE
    alt order not found
        BE-->>JP: error invalid order (matchStatus = unmatched)
    else amount matches
        BE->>DB: paymentStatus = paid
        BE-->>JP: Success + customer info
    end
```
