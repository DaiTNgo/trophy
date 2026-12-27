## Context

`apps/backend/src/lib/misa.ts` creates a MISA Customer for every order (`ensureMisaCustomer` → `createMisaCustomerWithAvailableAccountNumber`). The MISA OpenAPI offers no filter by MST, phone or email: `GET /Customers` takes only `page`, `pageSize` (max 100), `orderBy` and `isDescending`, and `GET /Customers/code` takes an exact code. When MISA rejects a duplicate MST, `resolveMisaOrderCustomer` falls back to a SaleOrder without a Customer. When `account_number` collides, the code tries suffixes `-1`…`-99`, one lookup each.

The backend already runs MISA jobs from `runScheduledTasks` in `apps/backend/src/index.ts` (every 15 minutes) and has a `routes/webhooks/` folder. Postgres schema is in `apps/backend/src/db/schema.ts`, applied with `db:push` (dev mode, no migrations).

## Goals / Non-Goals

**Goals:**

- Look Customers up by MST, phone and email without calling MISA at checkout.
- Reuse an existing MISA Customer instead of failing on a duplicate.
- Keep the mirror close to MISA through paging, webhook and reconcile.

**Non-Goals:**

- Scraping the MISA web UI with a headless browser.
- Mirroring Products or SaleOrders.
- Pushing Customer changes from the mirror back to MISA beyond what checkout already does.
- Resolving the MISA base URL / `api-key` difference (tracked separately).

## Decisions

**Mirror in Postgres, not on-demand lookups.** MISA cannot filter, so every on-demand lookup would page the whole list. A local table gives indexed lookups and removes MISA from the read path. Alternative rejected: headless browser, because it needs a real MISA user login stored in the system, breaks on UI/2FA changes, is slow inside the ~25 s checkout budget and likely violates MISA terms.

**Table `misa_customers`** with `misa_id` (unique), `account_number` (unique), `account_name`, `tax_code`, `phone`, `email`, `misa_modified_at`, `removed_at`, `synced_at`; indexes on `tax_code`, `phone`, `email`. Phone is stored through the existing `normalizePhoneForLookup`; tax code through `normalizeVietnamTaxId`, so lookups compare normalised values. A one-row `misa_customer_sync_state` holds the watermark and the last reconcile time.

**Three feeds, one upsert.** Backfill, incremental sync and webhook all call the same upsert keyed on `misa_id`. Incremental sync reads newest-first and stops at the watermark, so a quiet run costs one request. The webhook gives near-real-time updates but needs a MISA support ticket, so the scheduled sync is the baseline and the webhook is an optimisation.

**Reconcile for deletes.** Webhooks only cover add and edit. A daily (not 15-minute) full read marks rows absent from MISA as removed, only when the whole read succeeds.

**Lookup order in `resolveMisaOrderCustomer`.** Company orders: mirror by MST; individual orders: mirror by phone. Hit → use `account_number`, skip `POST /Customers`. Miss → existing create path, then upsert the created Customer into the mirror. MISA errors remain authoritative: a duplicate-MST rejection refreshes the mirror once and retries the lookup before falling back to a SaleOrder without Customer; "customer deleted" marks the row removed and re-resolves.

**Webhook auth.** A shared secret in an env var, checked in the route; payloads for other `layout_code` values are acknowledged and ignored. MISA's payload carries `objects` only by id, so the handler fetches `GET /Customers/id` for each, then upserts.

## Risks / Trade-offs

- [Mirror is stale, so a deleted Customer is matched] → MISA error handling marks the row removed and re-resolves; daily reconcile.
- [`GET /Customers` may not return `tax_code`, phone or email] → verify against the live API before building; if absent, fetch details per Customer by id during backfill.
- [Initial backfill is large] → page at 100 with a small delay, resumable by page number stored in sync state.
- [Personal data duplicated] → no PII in logs, no shopper-facing route, same retention as orders.
- [Two writers (checkout create and sync) race on the same Customer] → upsert by `misa_id` / `account_number`, idempotent.
- [Phone shared by several people yields the wrong Customer] → individual match uses phone only as today's `KH-<phone>` code already does; behaviour does not get worse.

## Migration Plan

1. `db:push` the two new tables.
2. Run the backfill once (admin-triggered or first scheduled run), then enable the lookup in `resolveMisaOrderCustomer` behind the mirror having a completed backfill; until then behave as today.
3. Ask MISA support to enable the webhook, then set the shared secret.
4. Rollback: disable the lookup path; checkout falls back to the current create flow. The tables can stay.

## Open Questions

- Does `GET /Customers` return `id`, `tax_code`, `office_tel`, `office_email`?
- Does the `GET /Customers` ordering by `modified_date` include soft-deleted rows?
- Webhook delivery guarantees (retries, ordering) and any request signature MISA sends.
