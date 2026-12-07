# DEVELOPMENT_LOG.md — Dated Changes & Milestones

## 2026-12-04 — Initial Inspection & AI Memory Initialization
- Inspected workspace root `c:\The Fruit Cup`. Verified `ref/` contents and absence of `.ai/`, `outputs/`, `AGENTS.md`, `fruit.jpg`, code, and `.git`.
- Recorded owner confirmations (`DEC-09`–`DEC-15`).

## 2026-12-04 — Phase 1 Implementation & Verification
- Scaffolded Next.js `16.5.0` + TypeScript + Tailwind CSS v4 + Prisma `7.10.1` + Vitest `5.1.2` + Playwright `1.65.2`.
- Created `prisma.config.ts` and `prisma/schema.prisma` (PostgreSQL).
- Built green/cream design tokens, accessible layout (`SiteHeader`, `SiteFooter`, skip link, mobile drawer), storefront/admin/staff shells, `/api/health`, RBAC permissions matrix, and order state machine.
- Verified `npm run db:validate`, `npm run db:generate`, `npm run typecheck`, `npm run lint`, `npm run test` (9/9 passed), `npm run build`, and production server startup on port `3099` returning HTTP `200` on `/`, `/admin`, `/staff`, and `/api/health`.
- Noted user's PostgreSQL error (`ERROR: 42P01: relation "public.profiles" does not exist`) for clarification before running Phase 2 migrations.
- Updated `prisma.config.ts` to auto-load `.env` and `.env.local` via `process.loadEnvFile` so Prisma CLI and Next.js share the same env configuration.

## 2026-12-04 — Customer Website Discovery Gate Stop
- Received Customer Website Development Prompt expecting an existing `React + Vite` + `Node.js + Express` + `Supabase` backend/admin phase.
- Inspected `c:\The Fruit Cup` and confirmed no Express API, Vite app, implemented Admin CRUD, Supabase SQL migrations, `.env.local`, or `outputs/` exist here (only our Phase 1 `Next.js 16 + Prisma` scaffold and `ref/`).
- Stopped before writing any Customer Website code per Discovery Gate rules and logged `GATE-01` in `BUGS_AND_ISSUES.md` and `CURRENT_STATE.md`.

## 2026-12-04 — Phase 2 Admin Panel Implementation
- Owner resolved `GATE-01` (`DEC-16`): confirmed `Next.js + Prisma + PostgreSQL`, authorized building Phase 2 (Backend APIs + Auth + Admin Panel) before Phase 3 (Customer Website), and requested proceeding with configurable code/schema/UI while `.env.local` is pending.
- Installed `@prisma/adapter-pg`, `pg`, `@types/pg`, and `zod`.
- Implemented `src/lib/prisma.ts`, `src/lib/http.ts`, `src/modules/auth/{password,session}.ts`, `src/modules/admin/{schemas,helpers}.ts`.
- Implemented `/api/auth/{login,logout,me}`, `/api/admin/bootstrap`, and RBAC-protected `/api/admin/{categories,products,variants,inventory,branches,settings,orders,staff}` routes.
- Built accessible Admin Panel UI (`src/app/admin/page.tsx` and `src/components/admin/*`) and added 7 new unit tests (16 total).
- Verified `db:validate`, `typecheck`, `lint`, `test` (6 files, 16 tests passed), `next build`, and unconfigured-DB runtime smoke checks (`/admin` 200, `/api/auth/me` 200, `/api/admin/products` 503).
- Updated `AdminAuthCard.tsx`, `SiteHeader.tsx`, and `page.tsx` so `/admin` always displays the Admin Login / Create First Admin form plus a read-only Admin Dashboard layout preview when PostgreSQL is not yet connected (preserving strict server-side auth); re-verified `typecheck`, `lint`, `test` (16/16), and `next build`.
- Diagnosed Supabase `P1001` timeout (Prisma's default 5s connect timeout vs ~7-9s handshake to `aws-0-ap-northeast-1.pooler.supabase.com:5432`) and `pg` `SELF_SIGNED_CERT_IN_CHAIN` on Supabase pooler; updated `prisma.config.ts` (`connect_timeout=30`), `src/lib/prisma.ts` (`connectionTimeoutMillis: 30000` and Supabase pooler TLS option), and `.env.local` URI params.
- Fixed `pg-connection-string` `sslmode=require` overriding `rejectUnauthorized: false` (`buildPgConnectionOptions` in `src/lib/prisma.ts`), generated initial SQL migration `prisma/migrations/20261204000000_init/migration.sql`, and added `scripts/setup-db.mjs` (`npm run db:setup`) for one-command VS Code DB setup.

## 2026-12-05 — Phase 3 Customer Website Implementation
- Improved `/admin` DB status diagnostics (`AUTH_FAILED` vs `TABLES_MISSING` vs `UNREACHABLE`) in `src/app/admin/page.tsx` and `AdminAuthCard.tsx`.
- Added `CustomerAddress` & `WishlistItem` to `prisma/schema.prisma` + additive migration `prisma/migrations/20261205000000_customer_addresses_wishlist/migration.sql`.
- Built customer registration (`/api/auth/register` locked to `CUSTOMER`), public catalog/product APIs, cart/wishlist/address/checkout/order APIs, and responsive UI (`/`, `/products/[slug]`, `/cart`, `/checkout`, `/account`, `/orders/[orderNumber]`).
- Added 7 Phase 3 unit tests (`25` total passing) and verified `typecheck`, `lint`, `vitest run`, `next build`, and production server HTTP `200` across storefront routes.

## 2026-12-05 — Switch to React + Vite + Express + `@supabase/supabase-js` (`DEC-17`)
- Replaced Next.js/Prisma scaffold with React 19 + Vite + Tailwind CSS v4 + Express + `@supabase/supabase-js`.
- Created `.env` (gitignored) with `VITE_SUPABASE_URL` & `VITE_SUPABASE_PUBLISHABLE_KEY`, `src/utils/supabase.ts`, `supabase/schema.sql` (including `profiles`, `roles`, `user_roles`, catalog, orders, settings, and RLS policies), Express backend (`server/`), and React pages (`src/pages/`).
- Verified `npm run check` (4 files / 9 tests passed), `npm run build` (`dist/`), and Express production server (`/` 200, `/admin` 200, `/api/health` 200 with `"supabaseConfigured": true`).
- Added Admin product image upload (`POST /api/admin/upload` saving validated JPG/PNG/WebP/GIF files up to 5 MB to `public/uploads/products/`) and `imageUrl` editing in `server/routes/admin.ts` and `src/pages/AdminPage.tsx`; verified `npm run check` (4 files / 10 tests passed) and `npm run build`.
- Updated `src/pages/AdminPage.tsx` with clearer button-styled `Add / Upload Image` (Add Product form) and `Add Image` / `Change Image` (Products list) controls, preserving form inputs if `adminPost` returns an error; verified `npm run check` (4 files / 10 tests passed), `npm run build` (`2.59s`), and live Vite/Express endpoints (`401` on unauthenticated `POST /api/admin/upload`, `200` on `/api/health`).
- Added shared `useProductLikes` hook (`src/hooks/useProductLikes.ts`) and visible **Like / Liked** toggle buttons + **Liked** filter chip across `HomePage.tsx` and `ProductDetailPage.tsx` (syncing to `wishlist_items` for signed-in users and `localStorage` for guest browsing).
- Added `productUpdateSchema` in `server/schemas.ts` (avoiding boolean default resets on partial `PATCH`), added `isPartyEligible` / `isFeatured` support in `PATCH /api/admin/products/:id`, added `Seasonal` & `Party-Size Eligible` checkboxes + `Party-Size: ON / OFF` toggles in `src/pages/AdminPage.tsx`, and added clear empty-state messages + `Show all menu items` reset in `src/pages/HomePage.tsx`.
- Completed Customer Website Audit & Gap-Completion (`DEC-18`): reconciled stale `.ai/` docs, authored additive `supabase/migrations/20261205_customer_completion.sql` (RLS narrowing, `handle_new_user`, atomic checkout/token receipt RPCs, coupons, verified reviews, product media), upgraded `server/routes/store.ts` & `server/schemas.ts`, upgraded customer pages & `CartContext.tsx` + `src/hooks/useServerQuote.ts`, and verified `npm run check` (4 files / 12 tests passed) and `npm run build` (`936ms`).
- Completed Staff Panel & Management System (`DEC-19`): authored separate additive `supabase/migrations/20261205_staff_panel.sql`, added role-ceiling overrides & `orders:assign_delivery` (`permissions.ts`), role-specific transitions (`state-machine.ts`), `staff_profiles.status` suspension check (`server/auth.ts`), Express `/api/staff/*` routes (`server/routes/staff.ts`) & Admin staff/delivery-assignment actions (`server/routes/admin.ts`), role-aware `StaffPage.tsx`, and extended `AdminPage.tsx` Staff & Orders tabs; verified `npm run check` (`5` files / `16` tests passed) and `npm run build` (`2.34s`).
- Hardened Admin Staff Management (`server/routes/admin.ts`, `src/pages/AdminPage.tsx`, `tests/unit/staff-routes-security.test.ts`): added `DELETE /api/admin/staff/:userId` soft access revocation, duplicate active role assignment `409` check, branch assignment controls, pending/saved permission overrides UI (`Save Permissions`), Suspend/Remove confirmation dialogs, and clear solo-admin/pending-migration guidance; verified `npm run check` (`5` files / `16` tests passed), `npm run build` (`1.45s`), and unauthenticated `DELETE /api/admin/staff/u1` returning `401`.
- Fixed `POST /api/admin/staff` `profiles` RLS violation (`new row violates row-level security policy for table "profiles"`): switched existing/repaired profile updates from `upsert` to `update`, allowed `is_admin_user` on `public.profiles` `INSERT` RLS (`supabase/schema.sql`, `20261205_staff_panel.sql`), and added `admin_ensure_profile_for_email` RPC.
- Added secure Supabase Auth password setup & recovery flow (`src/context/AuthContext.tsx`, `src/pages/AdminPage.tsx`, `src/pages/StaffPage.tsx`): Admins can send a **Set-Password Link** (`resetPasswordForEmail`) to staff, `/staff` handles `PASSWORD_RECOVERY` links to set a password directly in Supabase Auth, and signed-in staff can update their own password on **My Profile & Roles** without exposing plaintext passwords in APIs or DB.
