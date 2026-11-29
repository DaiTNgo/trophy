## ADDED Requirements

### Requirement: Province and ward selection from active zoning
Checkout SHALL replace free-text ward/province inputs with a province selector followed by a ward selector, both sourced from the active ward zoning via storefront endpoints (province list; wards of a province). The order SHALL store the selected ward code, ward name and province name.

#### Scenario: Select ward
- **WHEN** a shopper selects province `Thành phố Hà Nội` then `Phường Ba Đình`
- **THEN** the checkout submits ward code `00004` and the order address shows `Phường Ba Đình, Thành phố Hà Nội`

#### Scenario: Province change resets ward
- **WHEN** a shopper changes province after choosing a ward
- **THEN** the ward selection is cleared

### Requirement: Production time selection
After a ward is selected, checkout SHALL show the day range options returned by the quote as a required selector labelled from bounds (`1–2 ngày`, `3–5 ngày`, `Từ 6 ngày`) with each option's price. Only selectable options (coefficient > 0 for the ward's region) SHALL be returned to the storefront and shown; unavailable options SHALL NOT be listed. When the cart total quantity changes band, the selection SHALL reset to the nearest available option and the shopper SHALL be notified.

#### Scenario: Unavailable option hidden
- **WHEN** coefficient for `1-2` is 0 for the ward's region
- **THEN** the storefront quote does not include `1-2` and checkout shows only `3–5 ngày` and `Từ 6 ngày`

### Requirement: Checkout reveals ordering steps only after a price exists
Customer information (name, phone, email, province, ward, street), the purchase agreement and the submit button SHALL always be shown, except that the agreement and submit button SHALL be hidden when the order requires contacting the hotline. The submit button SHALL stay disabled, with a hint to choose the delivery address and production time, until a priced production time is selected. Production time, payment method and notes/VAT SHALL be shown together only when a province and ward are selected and the quote for that ward has status `ok`. While the quote for the selected ward is loading the checkout SHALL show a pricing-in-progress line instead; when the quote fails it SHALL show the error with a retry action. When the shopper changes the address and the new quote is not `ok`, the lower sections SHALL be hidden again without clearing values already entered. No production time SHALL be preselected; while none is chosen the submit button SHALL stay disabled with a hint to choose one.

#### Scenario: Ward selected in a served region
- **WHEN** a shopper selects `Thành phố Hà Nội` then `Phường Ba Đình` and the quote returns `ok`
- **THEN** production time, payment method and notes/VAT are shown below the customer information

#### Scenario: Before a ward is selected
- **WHEN** no ward is selected
- **THEN** customer information, the agreement and a disabled submit button with a hint to choose the address are shown, and the order summary has no prices

#### Scenario: Address changed to an unserved ward
- **WHEN** a shopper who already entered order notes switches to a ward whose quote is `contact_required`
- **THEN** production time, payment, notes/VAT, the agreement and the submit button are hidden, the contact message is shown, and the notes are kept if the shopper switches back

### Requirement: Contact-required UI
When the quote returns `contact_required`, or a cart line has lost its reference price after being added to the cart, checkout SHALL hide the ordering steps and show a localized message for the reason (vi/en locale files) with a link to the contact form prefilled with cart contents and the selected ward/province text. The contact form SHALL keep its existing MISA province list.

#### Scenario: Region not served
- **WHEN** the quote returns `region_not_served`
- **THEN** the ordering steps and submit button are hidden and the hotline/contact message is shown

### Requirement: Totals shown only after quote
The cart page SHALL show item quantities without any money total. Checkout SHALL show subtotal, VAT and total only from a successful quote.

#### Scenario: Cart page
- **WHEN** a shopper opens the cart
- **THEN** line quantities are shown and no subtotal or total amount is shown
