# Progress: misa-customer-mirror

## State (2026-12-17)

Code for tasks 2.1, 3.x, 4.x, 5.x and 6.x is implemented and verified:
`pnpm --filter backend check`, `test` (636 passed) and `build` pass; `./init.sh` passes.

Not done, needs the real environment:

- 1.1 / 1.2: call `GET /Customers` on the real MISA tenant and record the response shape (design open questions).
- 2.2: `pnpm --filter backend db:push` (no database was running in the session).
- 7.1 / 7.2: first backfill run and the MISA support ticket to enable the webhook.

## Evidence

- New: `src/lib/misa-customer-mirror.ts`, `src/lib/misa-customer-sync.ts`, `src/routes/webhooks/webhook-misa.ts` plus tests
  (`misa-customer-mirror.test.ts`, `misa-customer-sync.test.ts`, `misa-customer-resolution.test.ts`, `routes/webhooks/webhook-misa.test.ts`).
- Changed: `db/schema.ts` (`misa_customers`, `misa_customer_sync_state`), `lib/misa.ts` (pager, by-id fetch, mirror-first `resolveMisaOrderCustomer`), `lib/env.ts` (`MISA_WEBHOOK_SECRET`), `index.ts` (scheduled sync), `.env.example`.

## Decisions made while implementing

- `account_number` index is not unique: a Customer deleted and recreated in MISA can reuse a code under a new MISA id.
- A phone only matches mirror rows whose code starts with `KH-` (Customers created by this shop), so a company's office phone never attaches a shopper to that company.
- Webhook secret travels as the `key` query parameter because MISA only lets us register an address.
- The mirror is ignored until the backfill finishes, and any mirror error is treated as a miss so checkout never depends on it.
- Mirror errors log only the error name/status: Drizzle messages embed query parameters (phone, email).
- Assumptions to verify against the live API: `GET /Customers/id?ids=` shape (copied from `SaleOrders/id`), and that `GET /Customers` returns `id`, `tax_code`, `office_tel`, `office_email`, `modified_date`.

## Risks

- `misa-customer-sync.ts` is imported dynamically from `misa.ts` (cycle avoidance); the build prints an INEFFECTIVE_DYNAMIC_IMPORT notice, which is harmless.

## MISA rate limits (2026-12-20)

`apps/backend/src/lib/misa-rate-limit.ts` enforces MISA's per-60-second caps with an in-memory sliding window: `account` 10, and `contacts`, `customers`, `products`, `saleorders`, `stocks` 200 each. Every attempt (retries included) takes a slot. A request waits for a free slot up to 10 s (checkout default) and then fails with `MisaRateLimitError` (status 429, retried later by the order outbox); mirror sync pages may wait up to 70 s. The window is per process: a second backend instance or a manual `misa:customers` run in parallel would not share it.

## Webhook verification (2026-12-27)

- MISA docs: webhooks cover only `account` and `sale_order`, actions 1 (add) and 2 (edit). There is no Product webhook and no delete event. No request signature or retry policy is documented.
- Live tenant (read-only): `GET /Customers` returns `id`, `account_number`, `tax_code`, `office_tel`, `office_email`, `modified_date`. This closes 1.1.
- Bug fixed: `GET /Customers/id?ids=1,2` answers 200 with no data; ids must be repeated (`ids=1&ids=2`). Before the fix, an event with several Customers was lost silently. Covered by `misa-customers-by-id.test.ts`; the route now also warns when MISA returns fewer Customers than reported.
- Bug fixed: `MISA_WEBHOOK_SECRET` was missing from `docker-compose.yml` and `deploy.yml`, so production would always answer 401.
- End to end on a temporary Postgres: add then edit against a fake MISA updated the row; a simulated event with two real Customer ids stored both.
- Not done: a webhook actually sent by MISA (needs deploy, the GitHub secret and the support ticket).

## Webhook is listen-only (2026-12-27, user decision)

`webhook-misa` now only logs what MISA sends: no secret, no MISA read-back, no database write. `MISA_WEBHOOK_SECRET` was removed everywhere. This supersedes the webhook upsert and secret described above and in `design.md`. The 15-minute scheduled sync still fills `misa_customers`. `fetchMisaCustomersByIds` has no caller now; it is kept, with its test, for when the webhook updates data again. Add authentication before that happens. Logged payloads may contain customer data.

## Webhook removed (2026-12-27, user decision)

The MISA webhook route, its tests and `fetchMisaCustomersByIds` are deleted. This supersedes every webhook note above and in `proposal.md` / `design.md`. Customers reach the mirror only through the 15-minute scheduled sync and the daily reconcile. If by-id reads are needed again: MISA wants repeated parameters (`ids=1&ids=2`), not a comma-separated list.

## No scheduled sync; orders search the database (2026-12-27, user decision)

- The 15-minute customer sync and the daily reconcile are removed. This supersedes every scheduled-sync and reconcile note in this folder. `misa_customers` is filled once with `pnpm --filter backend misa:customers backfill`; `misa:customers sync` catches up by hand.
- It still changes on its own in three cases: a Customer this shop creates is added, a Customer MISA reports as deleted is marked removed, and a duplicate-MST rejection triggers one incremental read.
- Order flow: search `misa_customers` (MST for companies, phone for individuals), create in MISA only on a miss.
- Fixed: the phone search required a `KH-` code, but MISA's own codes are `KH<number>`, so almost no existing Customer matched. It now requires `is_personal` instead. A phone shared by several individuals matches only this shop's `KH-<phone>`, otherwise nobody (MISA holds one placeholder phone on 500+ Customers).
- Fixed: phones are compared in one spelling (`+84…`, `84…`, `9…` and `09…`).
- Fixed: MISA list pages start at 0. Backfill, sync and `tools/misa-customer-export` started at 1 and missed 100 Customers.
- Local database: the three missing tables were added (additive DDL from `drizzle-kit export`) and 3,938 Customers loaded. Production still needs the tables and one backfill.
- `misa_contacts` exists but no code reads or writes it.

## Daily sync (2026-12-27, user decision: once every 1-2 days)

- `processMisaCustomerSync` runs from the existing 15-minute timer but asks MISA only when `misa_customer_sync_state.last_synced_at` is 24 hours old. A failed run is retried on the next tick. An empty database is backfilled first, so production needs only the schema. This supersedes "no scheduled sync" above; the daily full reconcile stays removed.
- Cost, measured on live MISA: a run with nothing new is one `GET /Customers` (100 newest by `modified_date`), plus a token request when none is cached. Three changes also cost one request. Six Customers changed in the last 2 days and 45 in the last 7.
- MISA never reports deletions; a deleted Customer is noticed when an order that uses it is rejected.
- Verified: backend tests 673/673, type check, build. Local database got `last_synced_at` by `ALTER TABLE`.

## Migrations instead of db:push (2026-12-27, user decision)

- `drizzle/0002_misa_customers.sql` adds the three tables. The `db:push` script is removed and the repo docs describe generate + migrate.
- Tested on temporary databases: from empty, and from `0001` to `0002`. The local database matched except for two primary-key names, which were renamed; its history was marked as applied through `0002`. Row counts did not change.
- Not checked: production's `drizzle.__drizzle_migrations` must already hold `0000` and `0001`. If it is empty, the deploy stops at `0000` ("already exists") and keeps the old version running.

## Contacts are mirrored too (2026-12-27, user request)

- `misa_contacts` is filled and synced exactly like Customers (same daily task and `misa:customers` commands). Its position is row 2 of `misa_customer_sync_state`; a failure of one list does not stop the other. Migration `0003_misa_contact_account_code`.
- Order flow, company orders only: find the Contact with the shopper's phone, then email, inside the same Customer. A Contact of another company is never used or changed: when `LH-<phone>` belongs to one, this company gets its own `LH-<phone>-1`, `-2`… (user decision; the web no longer sends `PUT /Contacts`). The match is confirmed in MISA by code (one call), since MISA never reports deletions.
- Fixed: MISA returns the company's name in `account_name` and its code in `account_code`. The code compared the name with the code, so every repeat company order sent a needless `PUT /Contacts`.
- The sync command is bundled as `dist/backend/misa-customers.js`, so it also runs inside the production image (checked in a locally built image).

## Several matches: last changed wins (2026-12-28, user decision)

- When several individuals share a phone (or several Customers a tax code), the order uses the one with the newest MISA `modified_date` and creates nothing: the user reports that creating another one fails in MISA. The same applies to several Contacts inside one company. This supersedes "matches only this shop's `KH-<phone>`" above.
- The SaleOrder description names the record used and up to five others.
- If the chosen Customer was deleted in MISA, the next match is tried before a new one is created.
- An order without a tax code whose phone belongs only to companies is attached to the company changed last, with its own notice (user decision). Individuals always win over companies. No Contact is attached to such an order.
- Unchanged: a Contact of another company is never used.
