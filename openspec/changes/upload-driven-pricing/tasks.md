## 1. Setup & data model

- [x] 1.1 Verify `exceljs` license (`npm view exceljs license` = MIT) and add it to `apps/backend`
- [x] 1.2 Add `pricing_config_versions` table (kind, status, payload_json, source_file_key, uploader/reviewer/timestamps, review_note, restored_from_version_id) with partial unique indexes for one active / one pending per kind in `apps/backend/src/db/schema.ts`
- [x] 1.3 Add order columns `vat_amount`, `quote_snapshot_json` and order address ward code; run `pnpm --filter backend db:push`

## 2. Template parsing & validation (backend lib)

- [x] 2.1 Header code detection `Nhãn [CODE]` + season factor cell lookup, with unit tests (label+code, code only, reordered, missing/duplicate/unknown code)
- [x] 2.2 Coefficient parsing: numeric percent → basis points, reject text, negatives, >2 decimals, (0,10) range; unit tests
- [x] 2.3 Pricing table validation: contiguous quantity bands, contiguous open-ended day ranges per band, per-cell error list; unit tests with the seed table
- [x] 2.4 Ward zoning validation: code padding, name normalization, unique ward code, single region, province code ↔ name consistency; unit tests
- [x] 2.5 Cross-file region consistency check (both directions) with unit tests
- [x] 2.6 Diff builders for pricing and zoning payloads; unit tests (Cô Tô region change example)
- [x] 2.7 Template export (active data + `Hướng dẫn` sheet, Text-formatted code columns, REGION dropdown); round-trip test (export → parse → empty diff)

## 3. Pricing engine (backend lib)

- [x] 3.1 Quote calculator: total quantity → band, ward → region, day option availability, integer rounding to 1.000 ₫, VAT per line; unit tests for worked examples (420.000 ₫, 255.553,92 → 256.000 ₫, 8% VAT 33.600 ₫, mixed products 5+8 → 11–25)
- [x] 3.2 Outcomes `contact_required` (`quantity_exceeds_limit`, `region_not_served`) and validation errors (`ward_unknown`, `days_option_unavailable`, `variant_unpurchasable`); unit tests
- [x] 3.3 Active config loader with per-version cache for the ward payload

## 4. Admin API (Hono RPC)

- [x] 4.1 `routes/admin/pricing-config.ts`: download template, upload (admin → pending, super-admin → active), get diff, approve/reject (super-admin only, revalidate), list history, download original file, restore; export route type
- [x] 4.2 API contract tests via `app.request`: success shapes, validation error list, 401/403, pending replacement, approval cross-check failure, restore flows

## 5. Storefront API & orders

- [x] 5.1 Storefront endpoints: province list, wards by province, `POST checkout/quote`; contract tests (no coefficient/version data leaked)
- [x] 5.2 Update `routes/storefront/orders.ts`: accept ward code + day option + expected total, recompute quote server-side, 409 `quote_changed`, store unit price/VAT/total/snapshot; remove `priceAmount`-based pricing; update tests
- [x] 5.4 Storefront product/listing/search/collection APIs: add `purchasable` flag, return `priceAmount` null for non-purchasable variants, "from" price only over purchasable variants; never expose reference price; update tests
- [x] 5.3 Update `lib/misa.ts` sale order payload to use computed unit price; update `misa.test.ts`

## 6. Seed

- [x] 6.1 Convert `docs/` CSV parameters and ward `.xls` into two template xlsx files under `apps/backend/seed/pricing/` (Cô Tô → `TINH_CON_LAI`)
- [x] 6.2 Add `seed:pricing` script that activates both files as super-admin; verify the seed quote scenario (Hà Nội inner ward, 5 items, 3–5 days → 200%)

## 7. Admin UI

- [x] 7.1 Settings → "Bảng giá & phân vùng" route with two tabs (Hono RPC client)
- [x] 7.2 Upload flow with error table and diff preview; pending card with approve/reject for super-admin
- [x] 7.3 Version history table with download original and restore
- [x] 7.4 Pending badge in settings navigation
- [x] 7.6 Paged version history: `GET /:kind/versions?status&before&limit` returns active/pending separately plus a cursor page of closed versions; admin pins current versions, filters superseded/rejected/all, "Xem thêm" (2026-11-29)
- [x] 7.5 Rename variant price labels to "Giá hiển thị" and "Giá tham chiếu" in create/detail variant forms

## 8. Storefront UI

- [x] 8.1 Checkout province → ward combobox from storefront endpoints (replace free-text fields)
- [x] 8.2 Production time selector from quote options (disabled unavailable, price per option, reset on band change)
- [x] 8.3 Order summary shows subtotal, VAT, total from quote; submit sends expected total and handles `quote_changed`
- [x] 8.4 Contact-required UI with vi/en locale messages and link to prefilled contact form (MISA province list unchanged)
- [x] 8.5 Cart page shows quantities only (remove money totals)
- [x] 8.6 PDP/ProductCard/search: "Liên hệ" + contact CTA when not purchasable; no price (and no "Liên hệ") when purchasable without display price

## 9. Verification & handoff

- [x] 9.1 `pnpm --filter backend test`, `check`, `build`; `pnpm --filter admin build`; `pnpm --filter router-cf typecheck` and `build`
- [x] 9.2 `./init.sh` passes; manual run: upload → approve → quote → order in local stack
- [x] 9.3 Create/update `progress.md` and `session-handoff.md` in this change folder
