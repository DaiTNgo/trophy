## 1. Verify MISA API

- [x] 1.1 Call `GET /Customers` against the real MISA tenant and record whether the response carries `id`, `tax_code`, `office_tel`, `office_email` and `modified_date`
- [ ] 1.2 Record whether soft-deleted Customers appear in the list and how webhook payloads and signatures look (answers the design's open questions)

## 2. Schema

- [x] 2.1 Add `misa_customers` and `misa_customer_sync_state` to `apps/backend/src/db/schema.ts` with indexes on `tax_code`, `phone`, `email`
- [ ] 2.2 (local done 2026-12-27, production open) Apply with migration `0002_misa_customers`

## 3. Mirror library

- [x] 3.1 Add a `GET /Customers` pager in `apps/backend/src/lib/misa.ts` (page size 100)
- [x] 3.2 Create `apps/backend/src/lib/misa-customer-sync.ts` with the shared upsert (normalised phone and tax code)
- [x] 3.3 Implement backfill (resumable by page) and incremental sync with watermark
- [x] 3.4 Daily reconcile: dropped on 2026-12-27 (user decision)
- [x] 3.5 Add lookup helpers by tax code, phone and email that ignore removed rows
- [x] 3.6 Scheduled sync: once a day, changes only (2026-12-27, user decision)

## 4. Webhook

Dropped on 2026-12-27 (user decision); the daily sync is the only feed.

## 5. Checkout integration

- [x] 5.1 Make `resolveMisaOrderCustomer` look up the mirror first (MST for companies, phone for individuals) and skip `POST /Customers` on a hit
- [x] 5.2 Upsert a newly created Customer into the mirror
- [x] 5.3 On duplicate-MST rejection refresh the mirror once and retry the lookup before falling back to a SaleOrder without Customer
- [x] 5.4 On "customer deleted" mark the mirror row removed and re-resolve
- [x] 5.5 Only use the mirror once a backfill has completed; otherwise keep today's behaviour

## 6. Tests and verification

- [x] 6.1 Unit tests for upsert, watermark stop, reconcile and lookups with worked examples
- [x] 6.3 Update `apps/backend/src/lib/misa.test.ts` for the mirror-first customer resolution scenarios
- [x] 6.4 Confirm logs carry no phone or email
- [x] 6.5 Run `pnpm --filter backend test`, `check` and `build`, then `./init.sh`

## 7. Rollout

- [ ] 7.1 (local done 2026-12-27, production open) Run the backfill once on the target environment
- [x] 7.3 Update `progress.md` and `session-handoff.md` in this change folder
