# Progress — upload-driven-pricing

## 2026-11-26 — implementation session

### Done
- **Data model** (`apps/backend/src/db/schema.ts`): `pricing_config_versions` (kind, status, payload_json, source file key/name, uploader/reviewer, review note, restored_from) with partial unique indexes (one `active`, one `pending` per kind). Orders gained `ward_code`, `vat_amount` (default 0) and `quote_snapshot_json`.
- **Dependency**: `exceljs@4.4.0` (license verified MIT via `npm view exceljs license`). Removed the now-unused `vietnam-divisions-js` from storefront (checkout reads provinces/wards from the backend).
- **Backend lib** `apps/backend/src/lib/pricing/`:
  - `sheet-grid.ts` (header code `Label [CODE]` detection, season-factor lookup, data rows, instructions-sheet skip), `coefficient.ts` (percent → bps, rejects text/negative/>2 decimals/(0,10)), `pricing-table.ts` (band/day-range contiguity), `ward-zoning.ts` (code padding, name normalisation, unique codes, province name consistency), `cross-check.ts`, `diff.ts`, `xlsx.ts` (exceljs read + template export with `Hướng dẫn` sheet, Text code columns, REGION dropdown), `quote.ts` (BigInt basis-point maths, round half-up to 1.000 ₫, per-line VAT, contact_required outcomes), `active-config.ts` (per-version cache + ward index), `store.ts` (Drizzle store + in-memory store for tests), `service.ts` (submit/approve/reject/restore), `checkout-quote.ts`, `variant-pricing.ts`, `purchasability.ts`, `seed-defaults.ts`.
- **Admin API** `routes/admin/pricing-config.ts` (Hono RPC, mounted at `/api/admin/pricing-config`): summary, template download, versions, upload (typed `form` validator), diff, original file, approve/reject (super-admin), restore.
- **Storefront API** `routes/storefront/checkout.ts`: `GET /checkout/provinces`, `GET /checkout/provinces/:code/wards`, `POST /checkout/quote` (no coefficients, regions, reference prices or version ids in responses).
- **Orders** (`routes/storefront/orders.ts`): address = street + `wardCode`; server recomputes the quote, 409 `quote_changed` (with new quote) when `expectedTotalAmount` differs, 422 `ward_unknown` / `variant_unpurchasable` / `days_option_unavailable` / `region_not_served` / `quantity_exceeds_limit`; stores unit price, line subtotal, VAT, total, quote snapshot. Address JSON keeps `city` = ward name and `province` so admin, order lookup and MISA address text work unchanged. `priceAmount` no longer prices orders.
- **Purchasability**: storefront product detail/listing/search/collections/articles return `purchasable`, `priceAmount` null for non-purchasable variants, "from" price only over purchasable variants. `/orders/resolve` uses the reference price for validity.
- **MISA**: sale order already sends `item.unitPriceAmount`; added test pinning `price: "420000"` from a computed order.
- **Seed**: `apps/backend/seed/pricing/wards-source.csv` (converted once from the `.xls` with xlrd in a scratch venv; Cô Tô `07192` → `TINH_CON_LAI`; 3.321 wards, 34 provinces, 184 `NGOAI_THANH`), generated `bang-gia.xlsx` / `phan-vung-xa.xlsx` via `pnpm --filter backend seed:pricing:build`; `pnpm --filter backend seed:pricing [-- --force]` activates both as super-admin and asserts the seed scenario (Hà Nội inner ward, 5 items, 3–5 days → 200%).
- **Admin UI**: Settings → "Bảng giá & phân vùng" (`/settings/pricing`, `pages/pricing-config.tsx`, client `lib/pricing-config-client.ts` via `hc<AppType>`): two tabs, template download, upload with error table, diff preview, pending card with approve/reject (note required), history with original-file download and restore; "N chờ duyệt" badge on Settings and the entry. Variant labels renamed to "Giá hiển thị" / "Giá tham chiếu".
- **Storefront UI**: checkout province → ward selects from backend, production time radio options with per-option totals (disabled when unavailable, reset to nearest option with a notice on band change), summary shows subtotal/VAT/total only from a quote, `quote_changed` handling, contact-required panel (vi/en strings in `cart.json` → `checkout.*`) linking to `/contact?message=…` (contact form prefill only; MISA province list untouched). Cart page shows quantities only. PDP/ProductCard/search follow D10 (`Liên hệ` only when not purchasable; no price when purchasable without display price).
- **Baseline fix**: test files importing `"vitest"` (not resolvable for tsc) now import `"vite-plus/test"`; `check`/`typecheck` failed on HEAD because of this.

### Verification (this session)
- `pnpm --filter backend test`: 62+ files, all pass (pricing lib, admin pricing-config contract tests, storefront checkout contract tests, orders, listing, MISA, seed workbooks).
- `pnpm --filter backend check`: clean. `pnpm --filter admin` `tsc -b`: clean; admin tests 80/80. `pnpm --filter router-cf typecheck`: clean; storefront tests 41/41.
- Full `./init.sh`: see session-handoff.md for the latest result.

### Local DB + end-to-end run (2026-11-26, later)
- **Schema (1.3)**: `db:push` stops on a rename prompt because the dev DB still has `product_variants.allow_backorder` / `inventory_quantity` (no longer in the schema). Pushing would drop them, so the additive DDL was applied by hand instead: `pricing_config_versions` + 3 indexes, `orders.ward_code` / `vat_amount` / `quote_snapshot_json`, `product_variants.vat_rate`. A drizzle-kit dry run (aborted at the prompt) now shows only those two column drops plus drizzle's PK/index noise. Dropping them is left to the owner.
- **Seed**: `seed:pricing` activated pricing v1 + zoning v2; seed check OK (Ba Đình, 5 items, 3–5 days → 200%).
- **Manual run (9.2)**, local stack (backend 8787, admin 5174, storefront 5173, `.claude/launch.json`):
  - Admin (super-admin) uploaded a pricing file with season 110% → v3 active at once, diff "100% → 110%", v1 superseded.
  - Set variant 1 Giá tham chiếu 200.000 ₫, VAT 8% in the renamed variant editor.
  - Storefront: listing shows display price; cart shows quantity only; checkout Quảng Ninh → Cô Tô shows the contact panel (submit disabled, prefilled `/contact?message=`); province change cleared the ward; Hà Nội → Ba Đình listed 1–2 / 3–5 / từ 6 at 2.494.800 / 2.376.000 / 2.257.200 ₫.
  - Order #1 (5 × 3–5 days): unit 440.000, subtotal 2.200.000, VAT 176.000, total 2.376.000, address with ward/province, snapshot {pricing v3, zoning v2, NOI_THANH, band 1–10, coefficient 20000, season 11000}.
  - Restored v1 from history → v4 active (restored_from 1); new quote 2.160.000 ₫; order #1 unchanged.
- Not exercised live: admin → pending → super-admin approve/reject (only a super-admin account exists; covered by `pricing-config.test.ts`), MISA sync (not configured locally; covered by `misa.test.ts`).

### Not done / open
- Drizzle store (`createDrizzleStore`) has no DB-backed automated test; the live run above exercised it.
- Checkout i18n (follow-up, storefront only): the whole checkout flow now uses a `checkout` namespace (`app/locales/{vi,en}/checkout.json`, registered in `i18n.server.ts` and `entry.client.tsx`): form, terms dialog, order summary, production time, contact panel, payment instructions, bank app picker, order confirmation. Checkout and order confirmation take the language from i18n (cookie `lng`) instead of `?locale=`; meta tags come from a `getLocale` loader. `formatDisplayPrice` takes the localized contact label (`products:contact_short`). Verified with storefront typecheck, tests (41/41) and build; not re-checked in the browser (dev servers were stopped).
- **Storefront Hono RPC exception**: storefront has no `hono`/`backend` dependency and all calls go through `app/lib/api.ts` fetch helpers; the new checkout calls follow that pattern (documented blocker: adding the backend type dependency to the storefront is a cross-app change outside this scope).
- Ward template default when nothing is active is an empty sheet (seed defaults only exist for the pricing table at runtime; the ward seed lives in `seed/pricing/`).

### Risks
- Existing variants with `priceAmount` but no `referencePriceAmount` now show "Liên hệ" and cannot be ordered; variants with a reference price but no display price become orderable. Review reference prices before deploy (design D10).
- Orders created before this change have `vat_amount = 0` and no snapshot.

### Follow-ups (2026-11-26)
- Storefront quote returns only selectable production times (coefficient > 0); unavailable options are no longer listed (specs `checkout-quote`, `checkout-address-zoning`, design D7 updated).
- Checkout gating (agreed with owner): customer info always visible; production time, payment method, notes/VAT, agreement and submit appear together only when province + ward are chosen and the quote for that ward is `ok`. Loading line and error + retry while hidden; contact panel replaces the ordering steps (immediately when a cart line lost its reference price); hidden sections keep entered values; no preselected production time, hint under the disabled submit. Added requirement "Checkout reveals ordering steps only after a price exists" to `checkout-address-zoning`. Verified in the browser: hidden before ward, "Calculating price…" while loading, contact panel for Cô Tô with steps hidden, steps back with notes kept for Ba Đình.
- Adjusted with owner: the purchase agreement and submit button stay visible from arrival (submit disabled, hint "choose address and production time" before a price, "choose a production time" after) and hide only when the order requires contacting the hotline. Spec updated; verified in the browser (arrival, Cô Tô, Ba Đình).

- Province/ward pickers are searchable with the shadcn Combobox pattern: added `popover.tsx` and `command.tsx` via `shadcn add` (`@radix-ui/react-popover` MIT, `cmdk` MIT; existing `dialog.tsx` kept), new `app/components/ui/combobox.tsx` with a cmdk filter that is accent-insensitive per word (`app/lib/search-text.ts`, tested). Verified in the browser ("ho chi" → Thành phố Hồ Chí Minh, "dong hoa" → Phường Đông Hòa, quote shown after picking).
- Admin product detail: the Variants menu item is now "Sửa giá" and its drawer edits both Giá hiển thị and Giá tham chiếu per variant (`product-detail-variant-price-drawer.tsx`, replaces the single-column batch drawer), saved through the existing `PATCH /:id/variants/prices`. Verified in the browser (reference price 200000 → 210000 → 200000 saved, display price unchanged).

### Paged version history (2026-11-29)
- Why: history grows with every Excel upload; chosen over deleting versions (restores share `source_file_key`, orders keep `pricingVersionId` in their quote snapshot, history doubles as an audit trail).
- Backend: `PricingConfigStore.list(kind, { statuses, beforeId, limit })`, ordered by id desc (keyset cursor). `GET /api/admin/pricing-config/:kind/versions?status=all|superseded|rejected&before=<id>&limit=1..50` (default all, 10) returns `{ active, pending, versions, nextCursor }`; invalid query → 400 `Invalid history query`. Query validated with `validator("query")` so the RPC client is typed.
- Admin: `fetchPricingConfigHistory`; history pins pending + active rows, Select filter (default "Đã thay thế"), "Xem thêm" appends the next page, stale responses dropped after a filter switch.
- Tests: 8 new contract tests in `pricing-config.test.ts` (split current/closed, cursor paging, filters, default page size, empty kind, 401, invalid queries).
- Verified: `pnpm --filter backend test` (574/574), `check`, `build`; `pnpm --filter admin build`. Browser (local dev DB, superadmin): pinned active #4, filter switches send `status=superseded|rejected`, empty note for rejected; live API `limit=1` paging returned #3 then #1 with cursor null, `limit=99` → 400. "Xem thêm" button not clicked live (dev DB has < 10 closed versions; paging covered by API tests).
- `./init.sh` passes after the change.
- Not done: no retention/cleanup (phương án 2) — needs owner rules (how many superseded to keep, rejected retention).
