# ARCHITECTURE.md — React + Vite + Express + Supabase (`DEC-17`)

## 1. Active Stack

- **Frontend SPA:** **React 19 + Vite + React Router + Tailwind CSS v4** (`src/`). Uses `src/utils/supabase.ts` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`) for Supabase Auth and RLS-protected reads/writes, and Vite dev proxy `/api` -> `http://127.0.0.1:4000`.
- **Backend API:** **Node.js + Express + TypeScript (`tsx`)** (`server/`). Verifies Supabase Auth Bearer JWTs, maps `public.user_roles` (`super_admin`/`admin` -> `ADMIN`, `order_staff` -> `ORDER_STAFF`, `delivery_staff` -> `DELIVERY_STAFF`), exposes sanitized store endpoints (`/api/store/catalog`, `/api/store/products/:slug`, `/api/store/offers`, `/api/store/quote`, `/api/store/checkout`, `/api/store/orders/:orderNumber`, `/api/store/products/:slug/reviews`), enforces RBAC + Zod validation + order state transitions, and serves `dist/` in production.
- **Database & Auth:** **Supabase Managed PostgreSQL + Supabase Auth** (`supabase/schema.sql` + `supabase/migrations/20261205_customer_completion.sql`).

## 2. Security Boundaries

- `VITE_SUPABASE_PUBLISHABLE_KEY` is the only Supabase key exposed to the browser bundle.
- `SUPABASE_SERVICE_ROLE_KEY` is server-only in `.env` (never prefixed `VITE_`).
- Admin writes work via authenticated Supabase JWTs + `public.is_admin_user(auth.uid())` RLS policies (or service role when configured on Express).
- Store catalog & quote APIs strip internal stock quantities (`stock_qty`) and private settings (`gstin`, `legal_business_name`), verify variant prices/availability/coupons server-side, generate scoped receipt access tokens (stored hashed), and reject `RAZORPAY_UPI` until Phase 5.
