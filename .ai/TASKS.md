# TASKS.md — Granular Work & Acceptance

> **Note:** Earlier Next.js/Prisma setup and routes were superseded on 2026-12-05 by React + Vite + Express + Supabase (`DEC-17`).

## Phase 1 & Phase 2 (React + Vite + Express + Supabase)
- [x] Vite + React 19 + Tailwind CSS v4 + Express 5 + `@supabase/supabase-js` setup (`DEC-17`), green/cream design tokens, and Supabase Auth RBAC (`super_admin` / `admin` / `order_staff` / `delivery_staff`).
- [x] Applied initial `supabase/schema.sql` to live Supabase project and verified Admin Dashboard (`AdminPage.tsx`), categories/products/variants CRUD, product image upload (`/api/admin/upload`), and `Party-Size: ON / OFF` toggles.

## Customer Website Completion (`DEC-18`)
- [x] Initial Storefront (`/`), Product Detail (`/products/:slug`), Cart (`/cart`), Checkout (`/checkout`), Account (`/account`), Receipt (`/orders/:orderNumber`), and shared `useProductLikes` hook.
- [ ] Apply additive customer-completion migration (`supabase/migrations/20261205_customer_completion.sql`) in Supabase SQL Editor (`handle_new_user`, narrowed RLS, `receipt_access_token_hash`, `coupons`/`coupon_redemptions`, `product_reviews`, `product_media`, `create_customer_order` RPC).
- [ ] Upgrade Express Store APIs (`/api/store/catalog`, `/api/store/products/:slug`, `/api/store/offers`, `/api/store/quote`, `/api/store/checkout`, `/api/store/orders/:orderNumber`, `/api/store/products/:slug/reviews`).
- [ ] Upgrade Customer Pages (`HomePage`, `ProductDetailPage`, `CartPage`, `CheckoutPage`, `OrderReceiptPage`, `AccountPage`) for quote revalidation, nutrition display, stock checks, coupon application, verified-buyer reviews, scoped receipt tokens, and honest unconfigured tax/delivery disclosure.
- [ ] Set server-only `SUPABASE_SERVICE_ROLE_KEY` in `.env` and run live E2E guest checkout & receipt verification.

## Phase 4 (Prompt Phase 3) — Staff Panel & Management System
- [x] Role-ceiling permission overrides (`user_permission_overrides`), `orders:assign_delivery` split, role-scoped `canRoleTransitionOrderStatus`, and `staff_profiles.status` suspension check.
- [x] Implemented `/api/staff/me`, `/api/staff/orders`, `/api/staff/orders/:id/status`, `/api/staff/deliveries`, `/api/staff/deliveries/:id/status`, plus Admin `/api/admin/staff` (assign/invite, role/status/override management with last-admin guard) and `/api/admin/orders/:id/assign-delivery`.
- [x] Built role-aware `/staff` workspace (`StaffPage.tsx`) and extended `AdminPage.tsx` Staff & Orders tabs + allow/deny tests (`5` files, `16` tests passed).
- [ ] Apply `supabase/migrations/20261205_staff_panel.sql` in Supabase Dashboard -> SQL Editor and verify live DB staff & delivery workflows.
