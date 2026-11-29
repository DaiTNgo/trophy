# Session handoff — upload-driven-pricing

**State (2026-11-29):** 36/36 tasks done (7.6 paged history added 2026-11-29). `./init.sh` passes; schema applied to the local dev DB, seed activated, end-to-end run done (details in progress.md).

## Next
- Review and commit (nothing is committed yet), then `/opsx:archive upload-driven-pricing`.
- Owner decision: the dev DB still has `product_variants.allow_backorder` / `inventory_quantity`, which a plain `pnpm --filter backend db:push` would drop (it prompts interactively).
- Before deploy: review variant reference prices (purchasability follows Giá tham chiếu); run `seed:pricing` on the target DB.

## Things to know
- Storefront calls use `app/lib/api.ts` fetch helpers, not Hono RPC (documented exception).
- Seed sources: `apps/backend/seed/pricing/wards-source.csv` and `SEED_PRICING_TABLE`; regenerate xlsx with `pnpm --filter backend seed:pricing:build`.
- Dev DB now holds test order #1 and pricing versions 1–4 (v4 = restored seed, active).
