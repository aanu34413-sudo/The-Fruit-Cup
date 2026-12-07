# DECISIONS.md — Confirmed Decisions & Open Items

## Confirmed Decisions (from `ref/PROJECT_OVERVIEW1` & `ref/The Fruit Cup Logo Badge.png`)

- **DEC-01 (Brand & Model):** Single-brand store named **The Fruit Cup**, selling both online and via physical shops.
- **DEC-02 (Initial Product Direction):** Dry fruits are confirmed as an intended category alongside a broader food and drink range (exact catalog TBD).
- **DEC-03 (Fulfillment Modes):** Both customer pickup and local city delivery are required.
- **DEC-04 (Payment Methods):** UPI and Cash on pickup/delivery are required payment options.
- **DEC-05 (Billing):** Order receipts and GST invoices are requested (exact legal/tax behavior TBD).
- **DEC-06 (Special Features):** Seasonal menu, party-size ordering, gift notes, and nutrition info (only when accurate data is provided) are in scope.
- **DEC-07 (Visual Priority):** Fresh, natural aesthetic in **green and cream** with bright fruit accents; **easy product browsing** is the top UX priority.
- **DEC-08 (Staff Access):** Role-based staff access for order management and delivery is required.
- **DEC-09 (Catalog Positioning — Confirmed 2026-12-04):** Parfaits are one category alongside dry fruits, fresh fruit cups, and drinks.
- **DEC-10 (Color Direction — Confirmed 2026-12-04):** Leafy green and warm cream primary palette with bright fruit accents (aligned with `ref/PROJECT_OVERVIEW1` and `ref/The Fruit Cup Logo Badge.png`, superseding `ref/DESIGN1` berry-pink primary palette).
- **DEC-11 (Checkout & Accounts — Confirmed 2026-12-04):** Guest checkout plus optional customer accounts for v1.
- **DEC-12 (Payment Provider — Confirmed 2026-12-04):** Razorpay for UPI alongside distinct Cash on Pickup/Delivery handling (Phase 5 integration).
- **DEC-13 (Technical Stack — Confirmed 2026-12-04):** `[HISTORICAL — SUPERSEDED BY DEC-17]` Next.js (App Router, TypeScript) + Tailwind CSS + PostgreSQL + Prisma ORM + Vitest + Playwright.
- **DEC-14 (Bounded v1 Scope & Staff RBAC — Confirmed 2026-12-04):** Owner confirmed bounded v1 scope (browse/search/filters, product details with nutrition/allergens where supplied, cart, pickup/delivery, party-size ordering, gift notes, seasonal highlights, Razorpay UPI + Cash, receipts/GST invoices, Admin catalog/order/settings/staff management, Staff portals) and least-privilege Staff RBAC (`ORDER_STAFF`: prep/fulfillment status updates only; `DELIVERY_STAFF`: assigned deliveries and drop-off contact/address only). *(Initial review deferral superseded on 2026-12-05 by `DEC-18`.)*
- **DEC-15 (Phase 1 Placeholder Policy — Confirmed 2026-12-04):** Proceed with Phase 1 setup, design tokens, accessible layout foundation, and schema structure using clearly marked placeholders where real business/GST/catalog/delivery data are still pending; do not invent real claims, tax rates, or credentials.
- **DEC-16 (Phase 2 Architecture & Order Authorization — Confirmed 2026-12-04):** Initial Next.js + Prisma Phase 2–3 implementation authorized and built. *(`[HISTORICAL — SUPERSEDED BY DEC-17]`)*
- **DEC-17 (Architecture Switch to React + Vite + Express + Supabase — Confirmed 2026-12-05):** Owner explicitly instructed switching the project to **React + Vite** (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `@supabase/supabase-js`, `src/utils/supabase.ts`, `.env`) with a **Node.js + Express** API server (`server/`) and **Supabase PostgreSQL / Supabase Auth** (`public.profiles`, `public.roles`, `public.user_roles`), replacing the Next.js + Prisma scaffold.
- **DEC-18 (Customer Audit & Gap-Completion Authorization — Confirmed 2026-12-05):** Owner confirmed proceeding with customer-only completion: (a) tightening public RLS on `inventory_items` and `store_settings`, adding `handle_new_user()` profile trigger, atomic checkout RPC, and scoped receipt access token; (b) additive **Coupons/Offers** (`coupons`, `coupon_redemptions`), **Verified-Purchase Reviews** (`product_reviews`, defaulting to `PENDING` moderation), and **Product/Variant Gallery** (`product_media`) SQL migration ready for owner execution in Supabase SQL Editor; (c) live server quote/cart revalidation (`POST /api/store/quote`) with honest disclosure when tax/delivery rules remain unconfigured (`Razorpay UPI` remains deferred to Phase 5).
- **DEC-19 (Staff Panel & Management System Authorization — Confirmed 2026-12-05):** Owner confirmed implementing Staff Panel (`ORDER_STAFF` / `DELIVERY_STAFF` scoped Express APIs & `/staff` UI), `staff_profiles.status` suspension enforcement, role-ceiling per-user permission overrides, Admin staff invite/assign/suspend & delivery-assignment workflows, last-admin lockout guard, append-only `audit_logs`, and separate additive migration `supabase/migrations/20261205_staff_panel.sql` (without auto-executing live SQL).

---

## Open Decisions (Required Before Phase 5 Tax/Shipping/UPI Go-Live)

- **OPEN-01 (P0 — Location & GST):** City, country, legal business name, shop address(es), GST registration status, GSTIN, tax-inclusive vs exclusive pricing, and applicable GST rates/HSN codes per category (dry fruits vs fresh fruit cups/parfaits/drinks).
- **OPEN-02 (P1 — Initial Catalog & Selling Units):** Real launch products, prices, selling units (`250g`/`500g`, cup sizes, bundles), and verified nutrition/allergen data (entered and maintained in Admin Dashboard).
- **OPEN-03 (P2 — Shops & Inventory):** Existing vs planned shops; single central fulfillment vs multi-branch fulfillment; shared vs per-branch stock.
- **OPEN-04 (P2 — Delivery & Party Rules):** Delivery radius/pincodes, fee structure, operating hours, order cutoff times, cancellation rules, and party-size advance notice.
- **OPEN-05 (P2 — Service Role & Migration Execution):** Set server-only `SUPABASE_SERVICE_ROLE_KEY` in `.env` and apply `supabase/migrations/20261205_customer_completion.sql` in Supabase Dashboard -> SQL Editor for guest checkout/receipt tokens, coupons, reviews, and multi-image media.
- **OPEN-06 (P4 — Git Setup):** Install `git` locally for version control and deployment (`node`/`npm` are installed; `prisma` `DATABASE_URL` requirement is historical per `DEC-17`).
