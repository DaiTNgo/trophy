# Checkout: storefront → backend → Jetpay → MISA

Order reference format: `PT<order number>` (e.g. `PT123`). `orderNumber` equals the order's DB id.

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
    SF->>BE: POST /api/storefront/orders (items, customer, address, VAT, payment method)
    BE->>BE: Validate input, recompute price server-side
    BE->>MISA: Validate customer / VAT tax code
    BE->>DB: INSERT order (temp orderNumber)
    DB-->>BE: id
    BE->>DB: UPDATE orderNumber = id, insert order items
    BE->>BE: Copy customization media (failure ignored)

    opt payment method = bank_transfer
        BE->>JP: POST /orgs/transactions {orderId: "PT<n>", amount, domainWebsite}
        Note over BE,JP: GET/token calls retry on network error or 408/429/5xx.<br/>Transaction POST is not retried.
        alt success
            JP-->>BE: bank info, VietQR, order.description (transfer content)
            BE->>DB: bankhubStatus = initialized, paymentDescription = description
        else failure
            BE->>DB: bankhubStatus = failed (checkout continues)
        end
    end

    opt MISA configured
        BE->>DB: Read order (incl. paymentDescription)
        BE->>MISA: Find existing SaleOrder by code
        BE->>MISA: Ensure customer / contact
        BE->>MISA: POST /SaleOrders {sale_order_no = paymentDescription or "PT<n>", description: "MA THANH TOAN: ..."}
        alt success
            BE->>DB: misaSyncStatus = synced, misaSaleOrderId / No
        else failure
            BE->>DB: misaSyncStatus = failed (checkout continues)
        end
    end

    BE-->>SF: order + checkoutAccessToken
    SF-->>Shopper: Payment page (VietQR, transfer content)
```

## 2. Payment instructions retry (lazy)

```mermaid
sequenceDiagram
    actor Shopper
    participant SF as Storefront
    participant BE as Backend (/lookup, /payments)
    participant DB as PostgreSQL
    participant JP as Jetpay

    Shopper->>SF: Open payment / order lookup page
    SF->>BE: Payment instructions request
    BE->>DB: Load order
    alt bankhubStatus != initialized
        BE->>JP: POST /orgs/transactions {orderId: "PT<n>"}
        JP-->>BE: transfer content, VietQR
        BE->>DB: Save paymentDescription
        Note over BE,DB: MISA is NOT updated here; its sale_order_no stays as first synced
    end
    BE-->>SF: Bank info + transfer content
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
    JP->>BE: Webhook {msgId, transId, orderId: "PT<n>", amount}
    BE->>DB: Dedupe by msgId (replay stored response)
    BE->>BE: fromOrderReference: strip "PT" (also accepts "PT-123" / "123")
    BE->>DB: SELECT order WHERE orderNumber = n FOR UPDATE
    alt order not found
        BE-->>JP: error invalid order (matchStatus = unmatched)
    else amount matches
        BE->>DB: paymentStatus = paid
        BE-->>JP: Success + customer info
    end
```
