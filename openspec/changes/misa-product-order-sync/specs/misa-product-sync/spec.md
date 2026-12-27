## ADDED Requirements

### Requirement: MISA owns products

MISA is where products are created and managed. The backend SHALL NOT create, update or delete MISA products when a Trophy product or variant is created, published, edited or deleted, and SHALL NOT expose a route that does so.

#### Scenario: Publish leaves MISA alone

- **WHEN** an admin creates, publishes or renames a product
- **THEN** the change is saved in Trophy only and no MISA product request is made

#### Scenario: Deleting a linked variant keeps the MISA product

- **WHEN** an admin deletes a product or variant that is linked to a MISA product
- **THEN** only the Trophy record is deleted

### Requirement: Variant forms have no SKU

The admin product and variant forms SHALL NOT ask for a SKU. A variant update that omits `sku` SHALL keep the stored value.

#### Scenario: Editing a variant that already has a SKU

- **WHEN** an admin saves a variant that has a stored SKU
- **THEN** the stored SKU is unchanged
