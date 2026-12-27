## Why

MISA OpenAPI cannot look up a Customer by tax code (MST), phone or email: `GET /Customers` only pages (max 100 per page, sorted by `modified_date`) and `GET /Customers/code` needs the exact code. Checkout therefore creates a Customer blindly. A duplicate MST is rejected, so the SaleOrder is created with no Customer and an admin has to attach one by hand; a duplicate `account_number` costs up to 100 extra lookups. Owning a local copy of the MISA Customers removes both problems without scraping the MISA web UI.

## What Changes

- Add a local mirror table of MISA Customers (id, code, name, MST, phone, email, MISA `modified_date`, last-seen/removed markers), indexed on MST, phone and email.
- Add a backfill that pages through `GET /Customers` (100 per page) until exhausted.
- Add an incremental sync, run from the existing 15-minute scheduled tasks in `apps/backend/src/index.ts`, that reads `orderBy=modified_date&isDescending=true` and stops at the stored watermark.
- Add an optional webhook endpoint for MISA `account` add/edit events (enabled by a MISA support ticket) that upserts the mirror in near real time.
- Add a periodic full reconcile that marks mirror rows no longer returned by MISA as removed (MISA webhooks do not report deletes).
- Change SaleOrder customer resolution: look the order's MST (company) or phone (individual) up in the mirror first; reuse the matching Customer, and only call `POST /Customers` when there is no match.
- MISA stays the source of truth: a duplicate or "customer deleted" error from MISA still wins and refreshes the affected mirror row.
- Explicitly not done: headless-browser scraping of MISA.

## Capabilities

### New Capabilities

- `misa-customer-mirror`: local copy of MISA Customers, how it is filled (backfill, incremental, webhook, reconcile) and how it is looked up by MST, phone and email.

### Modified Capabilities

<!-- openspec/specs/ is empty; the SaleOrder customer-resolution behaviour is described as part of the new capability. -->

## Impact

- `apps/backend/src/db/schema.ts`: new mirror table plus a sync-state row (watermark); applied with `db:push`, no migration.
- `apps/backend/src/lib/misa.ts`: `resolveMisaOrderCustomer` / `ensureMisaCustomer` consult the mirror; new `GET /Customers` pager.
- New `apps/backend/src/lib/misa-customer-sync.ts`, wired into `runScheduledTasks` in `apps/backend/src/index.ts`.
- New webhook route under `apps/backend/src/routes/webhooks/`.
- Stores shopper-adjacent personal data (phone, email) in a second place: no logging of those values, admin-only access.
- Open point to verify against the live API: that the `GET /Customers` response includes `id`, `tax_code`, `office_tel` and `office_email`.
- MISA OpenAPI base URL and `api-key` header differ from what `misa.ts` uses today; confirming that is a prerequisite and out of scope here.
