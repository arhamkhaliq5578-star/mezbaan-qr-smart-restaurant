# Mezbaan · Smart QR Restaurant System

Guests scan the QR code on their table, browse the menu, order and call a waiter from their phone.
Staff approve orders on a live floor map, the kitchen cooks from a live display, and every screen
updates in under a second.

**Phase 1 (this release): the ordering loop**

| Screen | URL | What it does |
| --- | --- | --- |
| Launcher | `/` | Links to every screen and a printable QR code for each table |
| Guest app | `/table/5?k=<token>` | Menu with photos/art, search, diet & allergy filters, spice levels, portions, deals, cart, order, live tracker, Call Waiter |
| Floor map | `/floor` | Live table map (Available, Ordering, Waiting for food, Eating, Needs help, Bill requested), order approval, waiter calls with response timers, sound and push alerts |
| Kitchen display | `/kitchen` | Tickets routed per station (Tandoor, Curry, Grill, Drinks), New, Cooking and Ready lanes, colour-coded timers, one-tap status, bottleneck warnings |

## Run it in 1 minute (demo mode, no accounts needed)

```bash
npm install
npm run dev
```

Open http://localhost:3000. Without Supabase keys the app runs on in-memory demo data
(resets when the server restarts) and staff screens need no PIN.
Open the floor map on a laptop and a table's QR code on your phone (same Wi-Fi, use your
computer's IP instead of localhost) to watch orders move live.

## Platform, owner panel, loyalty and geofence (Phase 2)

| Screen | URL | Demo login |
| --- | --- | --- |
| Platform owner (all restaurants, plans, modules, suspend) | `/super-admin` | open in demo; `SUPER_ADMIN_PASSWORD` when live |
| Restaurant owner no-code panel | `/admin/settings` | slug `mezbaan`, PIN `1234` |
| Guest table hub | `/table/7?k=demo-table-7&source=nfc` | none |

- **Owner panel**: turn hub cards on or off (Wi-Fi, loyalty, mini-games, call waiter, anonymous
  feedback, Google review, social links, online payments), branding (logo, colours), Wi-Fi details,
  links, loyalty rules, geofence and full menu editing. Saving updates open guest phones live.
- **Loyalty**: guests join with phone + name and get a personal QR card (`MZ…` code). Staff scan
  it or type the phone from the floor map's ⭐ Loyalty button. One stamp per visit, with an
  owner-set cooldown enforced in Postgres (`loyalty_add_visit`). Stamp, Points or Tiers mode.
- **Geofence**: owner sets latitude, longitude and a 50–150 m radius. Orders, waiter calls and
  stamps are checked on the phone and again on the server (Haversine). Outside, the menu is
  read-only. "Demo bypass" lets you test away from the restaurant.
- **Source tracking**: point NFC tags at `…&source=nfc` and printed QR codes at `…&source=qr`;
  counts show in Insights and in the platform panel.
- Modules a restaurant's plan doesn't allow (set in `/super-admin`) stay off in its owner panel.

## Online payments (Phase 3)

Guests pay the whole bill from the table with **JazzCash** (wallet), **Easypaisa** (wallet) or a
**debit/credit card** (through JazzCash or Easypaisa, owner's choice), or tap **Pay at counter**.
Each restaurant connects its **own** merchant account in `/admin/settings` → Payments; Mezbaan never
holds the money and stores no merchant KYC.

- **Bill** = staff-approved orders that aren't paid yet. Starting a payment locks those orders
  (`orders.payment_status = pending`) so two phones can't pay twice; a newer attempt cancels the old one.
- **Paid only after verification.** JazzCash results must carry a valid `pp_SecureHash` (HMAC-SHA256 with
  the restaurant's Integrity Salt). Easypaisa redirects aren't signed, so every result is confirmed with
  Easypaisa's inquiry API. The amount must match the bill. `settle_payment` (Postgres) is idempotent.
- **Webhooks** (paste these into each gateway portal; the owner panel shows the exact URLs):
  `/api/payments/jazzcash/return`, `/api/payments/jazzcash/ipn`, `/api/payments/easypaisa/return`,
  `/api/payments/easypaisa/ipn`.
- **Re-check job:** call `/api/payments/recheck` every 5 minutes with `Authorization: Bearer $CRON_SECRET`
  (Cloudflare Cron Trigger or any cron service). It asks the gateway about stuck payments and expires
  abandoned ones after 30 minutes.
- **Demo mode** (no Supabase): without gateway keys a built-in test page (`/pay/demo`) stands in for the
  gateway so the full flow can be tried. It is refused on real deployments.
- Code: `src/lib/payments/` (adapters in `gateways/`, one file per gateway behind `GatewayAdapter`),
  migration `0005_online_payments.sql`.

Before going live with real money, run one sandbox payment per gateway: field names and response codes
follow the public JazzCash v1.1 and Easypay hosted-checkout specs, and each merchant's integration guide
can differ slightly.

## Connect Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. In **SQL Editor**, run the files in `supabase/migrations/` in order, then `supabase/seed.sql`
   (or use the Supabase CLI: `supabase link` then `supabase db push`).
3. Before going live, replace the predictable demo QR tokens:
   `update dining_tables set qr_token = encode(gen_random_bytes(12), 'hex');`
4. Copy `.env.example` to `.env.local` and fill in the URL, anon key, service role key,
   `STAFF_PIN`, `STAFF_SESSION_SECRET`, `SUPER_ADMIN_PASSWORD`, `SESSION_SECRET`, and for payments
   `PAYMENTS_ENCRYPTION_KEY`, `APP_BASE_URL` and `CRON_SECRET`.
   Upgrading an existing Phase 1 database: just run `0004_platform_loyalty_geofence.sql`, then
   `seed.sql` again (it only upserts demo rows). Change the demo owner PIN from `/super-admin`.
5. In **Realtime settings**, allow public channels (the app only broadcasts "table X changed"
   pings, never order data).
6. `npm run build && npm start`, or deploy to Vercel with the same environment variables.

## How it fits together

```
Phone (guest)  ─┐                      ┌─ Postgres functions (supabase/migrations/0002)
Floor map      ─┼─ Next.js API routes ─┤  place_order, approve_order, advance_item,
Kitchen        ─┘   (validation, auth) │  create_waiter_call, close_table_session …
      ▲                                └─ triggers keep totals, order and table status in sync
      └──── Supabase Realtime Broadcast: "table 7 changed" → each screen re-fetches its view
```

* **Security.** Browsers never touch tables directly. Row-level security is on for every table,
  with no browser policies; the server uses the service role key. A guest can only see and order
  for the table whose secret QR token they hold. Staff screens need the staff PIN (Phase 7 adds
  real staff accounts and roles).
* **Prices come from the database**, never from the phone. Totals, 16% GST, order numbers and
  status roll-ups are computed in Postgres.
* **Workflow rules live in the database**: an order can't reach the kitchen before staff approve
  it, items only move forward (Pending → Cooking → Ready → Served), repeat waiter taps don't spam
  staff, and only one sitting can be open per table.
* **Demo mode** (`src/lib/data/memory-repo.ts`) follows the same rules in memory, and the tests
  check both behave the same.

## Project structure

```
supabase/
  migrations/0001_core_schema.sql      all tables: menu, modifiers, combos, orders, waiter calls,
                                       payments, split bills, reviews + recovery, vouchers, games, loyalty
  migrations/0002_order_functions.sql  order workflow functions and status triggers
  migrations/0003_supabase_security.sql  row-level security and function permissions
  seed.sql                             demo restaurant (generated: npm run seed:sql)
src/
  app/                                 pages and API routes (/api/table/*, /api/staff/*, /api/events)
  components/customer|floor|kitchen|staff|ui
  lib/domain/                          pricing, status rules, ETA (shared by server, UI, tests)
  lib/data/                            Repo interface, SupabaseRepo, MemoryRepo, demo seed
  lib/realtime/                        broadcast publisher and the useLiveData hook
  lib/server/                          env, HTTP helpers, staff PIN
  proxy.ts                             protects /floor and /kitchen
tests/                                 database tests (in-memory Postgres) and domain tests
```

## Scripts

| Command | |
| --- | --- |
| `npm run dev` | Dev server |
| `npm test` | All tests, including the SQL migrations on an in-memory Postgres |
| `npm run typecheck` / `npm run lint` | Type and lint checks |
| `npm run seed:sql` | Regenerate `supabase/seed.sql` from `src/lib/data/seed.ts` |

## Roadmap

1. ✅ Ordering loop
   ✅ Platform admin, owner no-code panel, phone + QR loyalty, table hub, geofence
   ✅ Online payments: JazzCash, Easypaisa, cards, Pay at counter
2. Ask Mezbaan AI concierge (text and voice; English, Urdu, Roman Urdu) and smart ETA
3. Checkout: split bill, tips, Cash, Card, Apple Pay, Google Pay, Raast; email receipts and reviews
4. Instant recovery for 1–2 star reviews
5. Wait-time hub: Wi-Fi, loyalty, live trivia
6. Owner dashboard and AI inventory forecasting
7. Launch hardening: staff accounts, load tests, pilot
