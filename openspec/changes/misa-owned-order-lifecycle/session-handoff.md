# Session handoff — misa-owned-order-lifecycle

## State

All tasks done and verified (see `progress.md`). Nothing committed. The branch `migrate/db_env` also holds unrelated uncommitted work (pricing config, VAT rate, product variants); commit this change's files separately.

Files owned by this change:
- backend: `db/schema.ts` (orders block only), `lib/bankhub-payments.ts`, `lib/misa.ts` (`checkMisaSaleOrderById`), `lib/misa-payment-sync.ts`, `routes/admin/orders.ts`, `routes/admin/payment-transactions.ts` (new), `routes/admin/index.ts` (mount), `routes/storefront/orders.ts`, `routes/storefront/payments.ts`, and their tests.
- admin: `lib/orders-client.ts`, `lib/sidebar-config.ts` (Orders child), `App.tsx` (route), `pages/orders-list.tsx`, `pages/order-detail.tsx`, `pages/order-detail/*`, `pages/unmatched-transfers.tsx` (new).
- storefront: `app/lib/api.ts`, `app/components/checkout/PaymentInstructions.tsx`, `app/routes/order-lookup.tsx`, `app/locales/{vi,en}/{checkout,order-lookup}.json`.

## Next steps

1. Review and commit.
2. Before deploying: snapshot the production DB, then `db:push` (drops two columns, adds four).
3. With real MISA credentials, open a synced order in admin and confirm the snapshot labels and the payment re-push.
4. Archive the change (`/opsx:archive`) once deployed.

## Open questions (defaults applied)

- Mistaken assignment cannot be undone from the admin.
- Assign and payment re-push are available to every admin, not only super-admin.
