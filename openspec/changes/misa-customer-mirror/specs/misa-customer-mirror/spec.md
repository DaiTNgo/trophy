## ADDED Requirements

### Requirement: Local mirror of MISA Customers

The system SHALL keep a local table of MISA Customers holding the MISA id, `account_number`, `account_name`, `tax_code`, phone, email and MISA `modified_date`, and SHALL support lookup by tax code, by phone and by email.

#### Scenario: Lookup by tax code

- **WHEN** the mirror holds a Customer with `tax_code` `0123456789` and a lookup by `0123456789` is made
- **THEN** that Customer is returned

#### Scenario: Lookup with no match

- **WHEN** no mirrored Customer has the requested tax code, phone or email
- **THEN** the lookup returns no Customer

#### Scenario: Phone lookup

- **WHEN** one individual has the phone `0901234567` and the lookup uses `+84 901 234 567`
- **THEN** that Customer is returned, whatever its MISA code

#### Scenario: Phone shared by several individuals

- **WHEN** several individuals share the phone
- **THEN** the one MISA changed last is used and no Customer is created
- **AND** the SaleOrder description names the Customer used and the others

#### Scenario: Company phone

- **WHEN** an order has no tax code and only companies have its phone
- **THEN** the company MISA changed last is used and no Customer is created
- **AND** the SaleOrder description asks staff to check the company

#### Scenario: Removed Customers are not returned

- **WHEN** a mirrored Customer is marked removed
- **THEN** lookups do not return it

### Requirement: Backfill of existing Customers

The system SHALL load every existing MISA Customer into the mirror by paging `GET /Customers` at 100 records per page until a page returns fewer than 100 records.

#### Scenario: Backfill across pages

- **WHEN** MISA holds 250 Customers and the backfill runs on an empty mirror
- **THEN** three pages are requested and the mirror holds 250 Customers

#### Scenario: Backfill is repeatable

- **WHEN** the backfill runs again over an already filled mirror
- **THEN** rows are updated in place and no duplicate rows appear

### Requirement: Incremental sync

Once every 24 hours, when an operator runs the sync, or when MISA reports a duplicate tax code, the system SHALL read MISA Customers ordered by `modified_date` descending and upsert them into the mirror, stopping at the first Customer whose `modified_date` is not newer than the stored watermark, then advance the watermark.

#### Scenario: New and edited Customers are picked up

- **WHEN** two Customers were created or edited in MISA since the last run
- **THEN** both are upserted and the watermark moves to the newest `modified_date`

#### Scenario: Nothing changed

- **WHEN** the first Customer returned is not newer than the watermark
- **THEN** no row is written and the run ends after one request

#### Scenario: MISA is unavailable

- **WHEN** MISA returns an error or times out during the sync
- **THEN** the watermark does not advance and the next run retries

### Requirement: SaleOrder reuses a mirrored Customer

When creating a MISA SaleOrder, the system SHALL look the order's tax code (company) or phone (individual) up in the mirror first, SHALL attach the matching Customer without calling `POST /Customers`, and SHALL call `POST /Customers` only when the mirror has no match.

#### Scenario: Company with an existing tax code

- **WHEN** an order carries a VAT tax code that matches a mirrored Customer
- **THEN** the SaleOrder is created with that Customer and no Customer is created

#### Scenario: New individual

- **WHEN** an order's phone matches no mirrored Customer
- **THEN** the Customer is created in MISA, upserted into the mirror and attached to the SaleOrder

#### Scenario: Mirror says match but MISA says deleted

- **WHEN** MISA rejects the SaleOrder because the Customer was deleted
- **THEN** the mirror row is marked removed and the Customer is resolved again

#### Scenario: MISA still reports a duplicate

- **WHEN** `POST /Customers` is rejected as a duplicate tax code despite no mirror match
- **THEN** the system refreshes the mirror from MISA and, if a match is now found, attaches it; otherwise it creates the SaleOrder without a Customer as it does today

### Requirement: SaleOrder reuses a mirrored Contact

The system SHALL mirror MISA Contacts with the same backfill and daily sync as Customers. For an order with a tax code it SHALL first look for a Contact of the resolved Customer by phone, then by email, and create one only when there is no match.

#### Scenario: Known Contact of the company

- **WHEN** the Customer has a mirrored Contact with the shopper's phone and MISA still has it
- **THEN** the SaleOrder uses that Contact and no Contact is created or changed

#### Scenario: Several Contacts of the company match

- **WHEN** the Customer has several Contacts with the shopper's phone
- **THEN** the one MISA changed last that still exists is used
- **AND** the SaleOrder description names the Contact used and the others

#### Scenario: Same phone under another company

- **WHEN** only another Customer has a Contact with that phone
- **THEN** that Contact is neither used nor changed
- **AND** a separate Contact is created for this Customer, coded `LH-<phone>-<n>` when `LH-<phone>` is taken

#### Scenario: Contact deleted in MISA

- **WHEN** MISA no longer returns the mirrored Contact by code
- **THEN** it is marked removed and a Contact is created for the order

### Requirement: Personal data handling

The system SHALL NOT write mirrored phone numbers or email addresses to logs and SHALL expose the mirror only to backend code, not through shopper-facing routes.

#### Scenario: Sync logging

- **WHEN** a sync run logs its result
- **THEN** the log carries counts and timestamps only
