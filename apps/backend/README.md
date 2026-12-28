## Backend scaffold

This app is a Node.js server (`@hono/node-server`) using:

- `Hono` for HTTP routing
- `Hono RPC` for type-safe client inference
- `Drizzle ORM` with PostgreSQL
- A local filesystem volume for object storage (`src/lib/storage.ts`)

Local dev runs on `http://localhost:8787`.

## Commands

```txt
pnpm --filter backend dev
pnpm --filter backend build
pnpm --filter backend check
```

Apply schema changes to the database (requires `DATABASE_URL`). After editing
`src/db/schema.ts`, generate a migration, read its SQL, then apply it:

```txt
pnpm --filter backend db:generate --name <change>
pnpm --filter backend db:migrate
```

## First admin

Create the first super-admin account via the admin UI at `/onboarding`. Alternatively, POST to the bootstrap endpoint directly:

```txt
curl -X POST http://localhost:8787/api/admin/bootstrap \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"admin1234"}'
```

The admin UI signs in with `username + password`, not email.

## Telegram error alerts

Every backend log line at `error` level or above is also sent to a Telegram chat, plus bank transfers
that match no order. Browser logs are excluded (public endpoint). A repeated problem is sent once per
15 minutes, then summarized. MISA SaleOrders are reported one by one: ✅ created, 🟡 created but staff
must check it (duplicate or missing Customer/Contact), ⚠️ every failed attempt with the next retry time.
Order notices have their own limit (60 per 15 minutes), apart from errors (20). Only the fields listed in `src/lib/telegram-alert.ts` are sent.

1. In Telegram, message `@BotFather`, send `/newbot`, and copy the token.
2. Open the new bot and send it any message (or add it to a group and send a message there).
3. Put `TELEGRAM_BOT_TOKEN=...` in `apps/backend/.env` (git-ignored; never `.env.development`, which is committed).
4. `pnpm --filter backend alerts:test` waits for that message and prints the chat id. Set `TELEGRAM_ALERT_CHAT_ID` and run it again to send a test alert.
5. Production: add both values as GitHub Actions secrets, then deploy.

## MISA integration

Set `MISA_CLIENT_ID`, `MISA_CLIENT_SECRET` and `MISA_API_BASE_URL` in the root `.env` (see `.env.example`). Do not commit real MISA secrets.

MISA owns products: Trophy never creates, updates or deletes them. Checkout calls the backend MISA client directly to create orders. The admin proxy at `GET /api/admin/misa/products` is a read-only lookup; it never returns the MISA bearer token.

Before applying the migration, the schema requires `product_variants.misa_product_id`, `misa_sync_status`, `misa_last_error`, and `misa_synced_at` for per-variant MISA synchronization, plus the order MISA sync fields defined in `src/db/schema.ts`. Migration generation and application are intentionally operator-owned for this change.

Useful Bruno requests after checkout or while debugging:

```http
POST {{backend_url}}/api/storefront/orders
Content-Type: application/json

{{checkout_payload}}
```

```http
GET {{backend_url}}/api/admin/misa/products?q=SKU-1
Authorization: Bearer {{admin_session_token}}
```

## Customization asset storage

Uploaded assets are stored under `STORAGE_DIR` (default `./storage`). Image uploads
are private and are served through `/api/customizations/assets/:id/content`.

## Default fonts

The built-in Sans, Serif and Script font files live in `apps/backend/fonts/` and are served at
`/fonts/*`. They are read from `FONTS_DIR` (default `./fonts`, relative to the working directory).
The Docker image sets `FONTS_DIR=/app/fonts`.

## Client type sharing

Client apps can infer API types directly from this backend package:

```ts
import { hc } from "hono/client";
import type { AppType } from "backend/client";

const client = hc<AppType>("http://localhost:8787");

const res = await client.api.samples.$post({
  json: {
    name: "First sample",
  },
});
```

`AppType` is exported from `apps/backend`, so the client does not need to redefine request or response types.
