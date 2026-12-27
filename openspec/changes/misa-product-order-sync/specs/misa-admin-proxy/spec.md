## ADDED Requirements

### Requirement: Admin can look up MISA products

The backend SHALL expose a protected admin-only, read-only proxy route for listing MISA products, acquiring MISA bearer tokens server-side and never returning the token to the browser.

#### Scenario: List MISA products

- **WHEN** an authenticated admin requests the MISA products proxy
- **THEN** the backend returns normalized MISA product data

#### Scenario: Proxy rejects unauthenticated access

- **WHEN** a request has no valid admin session
- **THEN** the backend returns an authorization error without calling MISA

#### Scenario: Proxy cannot change MISA products

- **WHEN** a create, update or delete request is sent to the proxy
- **THEN** the backend returns not found without calling MISA

### Requirement: Admin can inspect MISA products in a standalone screen

The admin app SHALL provide a separate MISA Products route with search, refresh, product code display, and copy-code behavior without changing the Trophy product editor.

#### Scenario: Search MISA products

- **WHEN** an admin enters a product code or name query
- **THEN** the screen requests the MISA proxy and displays matching products

#### Scenario: Copy product code

- **WHEN** an admin activates copy on a MISA product
- **THEN** the product code is copied to the clipboard and the UI shows completion feedback
