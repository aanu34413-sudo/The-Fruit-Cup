# DEPLOYMENT.md — Environments, Hosting & Release Policy

**Status:** Local React + Vite + Express dev/build verified and connected to live Supabase project (`VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY`). `git` and staging/production hosting remain unconfigured.

## Local Startup Steps (Verified)
1. `npm install`
2. Copy `.env.example` to `.env` and set `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL`, and `SUPABASE_SERVICE_ROLE_KEY` (never commit `.env` or prefix service-role/provider secrets with `VITE_`).
3. Apply `supabase/schema.sql` (and `supabase/migrations/20261205_customer_completion.sql`) in Supabase Dashboard -> SQL Editor.
4. `npm run dev` (Vite on `5173`, Express API on `4000`), or `npm run build && npm run start` (Express serves `dist/` + `/api/*`).

## Required Environment Variables (Names Only — Never Commit Values)
- `VITE_SUPABASE_URL` — Public Supabase project URL (browser + Express)
- `VITE_SUPABASE_PUBLISHABLE_KEY` — Public Supabase publishable key (browser + Express)
- `SUPABASE_URL` — Server-side Supabase URL
- `SUPABASE_SERVICE_ROLE_KEY` — Server-only Supabase service-role key (required for guest checkout & privileged receipt lookups)
- `PORT` — Express API port (defaults to `4000`)
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` — Phase 5 Razorpay sandbox/live keys (server-only)
