## ADDED Requirements

### Requirement: Price formula
For each cart line the unit price SHALL be `round_to_1000(referencePriceAmount × regionCoefficient × seasonFactor)` (half up), where the region coefficient is taken from the active pricing table for the quantity band of the order's total quantity, the selected day range, and the region of the selected ward. Line subtotal SHALL be unit price × line quantity. Calculation SHALL use integer arithmetic on basis points.

#### Scenario: Worked example
- **WHEN** an order has 5 units of a variant with reference price 200.000 ₫, ward in region `NOI_THANH`, day range 1–2, season factor 100%, coefficient 210%
- **THEN** unit price is 420.000 ₫ and line subtotal is 2.100.000 ₫

#### Scenario: Rounding
- **WHEN** reference price is 123.456 ₫, coefficient 207% and season factor 100%
- **THEN** unit price is 256.000 ₫ (255.553,92 rounded to the nearest 1.000)

### Requirement: Quantity band uses total order quantity
The quantity band SHALL be selected by the sum of quantities across all lines of the order, regardless of product, and the same band SHALL apply to every line.

#### Scenario: Mixed products
- **WHEN** a cart has 5 trophies A and 8 medals B
- **THEN** both lines use the 11–25 band coefficients with their own reference prices

### Requirement: VAT
VAT SHALL be computed per line as `round(lineSubtotal × rate)` to 1 ₫ using the variant `vatRate` (`'5%'`, `'8%'`, `'10%'`); `'0%'`, `'KCT'` and null SHALL yield 0. Order total SHALL be subtotal + VAT.

#### Scenario: 8% VAT
- **WHEN** a line subtotal is 420.000 ₫ and vatRate is `8%`
- **THEN** VAT is 33.600 ₫ and the line contributes 453.600 ₫ to the total

### Requirement: Contact-required outcomes
The quote SHALL return `status: "contact_required"` with reason `quantity_exceeds_limit` when the total quantity is above the highest bounded band, and `region_not_served` when every day range of the band has coefficient 0 for the ward's region. No order SHALL be created in these cases.

#### Scenario: Over 100 units
- **WHEN** the total quantity is 101
- **THEN** the quote returns `contact_required` / `quantity_exceeds_limit`

#### Scenario: Unserved province
- **WHEN** the ward is in region `TINH_CON_LAI` whose coefficients are all 0
- **THEN** the quote returns `contact_required` / `region_not_served`

### Requirement: Day range options
The quote SHALL return only the selectable day range options of the current band (coefficient > 0 for the ward's region), each with a stable key `"<daysMin>-<daysMax|inf>"`, its bounds and its order total. Selecting an option that is not selectable SHALL be a 422 validation error `days_option_unavailable`.

#### Scenario: Too fast for province
- **WHEN** total quantity is 5 and the ward is `TINH_PHUC_VU`
- **THEN** the quote lists only options `3-5` and `6-inf`

### Requirement: Quote validation errors
The quote and order endpoints SHALL return 422 with code `ward_unknown` when the ward code is not in the active zoning, and `variant_unpurchasable` when a variant has no reference price.

#### Scenario: Ward removed by new zoning
- **WHEN** a client quotes with a ward code absent from the active zoning
- **THEN** the response is 422 `ward_unknown`

### Requirement: Order uses server-side quote and snapshot
Order creation SHALL recompute the quote server-side from the submitted lines, ward code and day option, and SHALL reject with 409 `quote_changed` when the client-submitted expected total differs. The order SHALL store unit price, line subtotal, VAT amount, total, and a quote snapshot (pricing and zoning version ids, ward code/name, province, region, quantity band, day range, coefficient bps, season bps, reference price per line). Later config changes SHALL NOT alter existing orders.

#### Scenario: Config changed between quote and submit
- **WHEN** a pricing version is activated after the shopper saw a quote of 2.268.000 ₫ and the new total differs
- **THEN** order creation returns 409 `quote_changed` with the new quote

#### Scenario: Snapshot preserved
- **WHEN** an order exists and a new pricing table is activated
- **THEN** the order's amounts and snapshot remain unchanged

### Requirement: MISA receives computed price
The MISA sale order payload SHALL use the computed unit price of each order item as `price`.

#### Scenario: MISA payload
- **WHEN** an order with unit price 420.000 ₫ is synced
- **THEN** the sale order mapping has `price` "420000"

### Requirement: Display price vs reference price
`priceAmount` SHALL be labelled "Giá hiển thị" and used only for display on product listing and detail pages. `referencePriceAmount` SHALL be labelled "Giá tham chiếu" and SHALL be the only price used for checkout calculation.

#### Scenario: Display price differs
- **WHEN** a variant has display price 300.000 ₫ and reference price 200.000 ₫
- **THEN** the PDP shows 300.000 ₫ and the checkout quote uses 200.000 ₫

### Requirement: Purchasability follows reference price
A variant SHALL be purchasable if and only if it has a reference price. A variant without a reference price SHALL be shown as "Liên hệ" on storefront regardless of its display price and SHALL NOT be addable to checkout. A purchasable variant without a display price SHALL be shown without any price and without "Liên hệ". Publishing SHALL NOT require a reference price. Storefront APIs SHALL expose a `purchasable` flag and SHALL NOT expose the reference price.

#### Scenario: Reference price only
- **WHEN** a variant has reference price 200.000 ₫ and no display price
- **THEN** the PDP shows no price, the variant can be added to cart, and checkout quotes it from 200.000 ₫

#### Scenario: No reference price
- **WHEN** a variant has display price 300.000 ₫ and no reference price
- **THEN** the PDP shows "Liên hệ", add-to-cart leads to the contact flow, and order creation for it returns 422 `variant_unpurchasable`

#### Scenario: Publish without reference price
- **WHEN** an admin publishes a product whose variants have no reference price
- **THEN** publishing succeeds
