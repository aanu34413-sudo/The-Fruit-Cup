# The Fruit Cup

E-commerce Storefront, Admin Dashboard, and Staff Portal for **The Fruit Cup** built with **React + Vite**, **Node.js + Express**, and **Supabase** (`@supabase/supabase-js`).

## Stack

- **Frontend:** React 19 + Vite + React Router + Tailwind CSS v4 (`src/utils/supabase.ts`)
- **Backend:** Node.js + Express + TypeScript (`server/index.ts`)
- **Database & Auth:** Supabase PostgreSQL + Supabase Auth (`supabase/schema.sql`)
- **Testing:** Vitest + Playwright

## Getting Started

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure `.env` (already ignored by Git — see `.env.example`):
   - `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (browser client)
   - `SUPABASE_URL` and optional `SUPABASE_SERVICE_ROLE_KEY` (server-only, required for guest checkout/receipt lookup)
3. Apply the Supabase database schema:
   - Open **Supabase Dashboard → SQL Editor → New query**, paste `supabase/schema.sql`, and click **Run**.
4. Start both Vite (`http://localhost:5173`) and Express (`http://localhost:4000`):
   ```bash
   npm run dev
   ```
   - Storefront: `http://localhost:5173/`
   - Admin Login & Dashboard: `http://localhost:5173/admin` (sign in with a Supabase Auth user assigned `super_admin` or `admin` in `public.user_roles`)
   - Customer Account: `http://localhost:5173/account`
   - Staff Portal: `http://localhost:5173/staff`

## Quality Commands

- `npm run typecheck` — `tsc --noEmit`
- `npm run lint` — ESLint
- `npm run test` — Vitest unit tests
- `npm run check` — Runs typecheck, lint, and unit tests
- `npm run build` — Production TypeScript check + Vite bundle (`dist/`)
