# Session handoff: misa-customer-mirror

1. Production: the deploy applies migrations `0002` and `0003`, then the backend loads every Customer and Contact by itself within about 30 minutes (or run `misa:customers backfill`). Until that finishes, orders look Customers up in MISA by code as before.
2. Changes are read once a day; run `misa:customers sync` to get them now, or on the server `docker compose exec backend node dist/backend/misa-customers.js sync`.

There is no webhook. See the last section of `progress.md`.
