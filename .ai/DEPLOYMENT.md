# DEPLOYMENT.md — Environments, Hosting & Release Policy

**Status:** Deployed on Vercel (`api/index.ts` Express Serverless + Vite `dist/` SPA via `vercel.json`) and connected to Supabase (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL`).

## Local Startup Steps (Verified)
1. `npm install`
2. Copy `.env.example` to `.env` and set `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and (for Phase 5 test mode) `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`. Never commit `.env` or prefix secrets with `VITE_`.
3. Apply `supabase/schema.sql`, `20261205_customer_completion.sql`, `20261205_staff_panel.sql`, and `20261207_phase5_payments_invoicing.sql` in Supabase Dashboard -> SQL Editor.
4. `npm run dev` (Vite on `5173`, Express API on `4000`), or `npm run build && npm run start`.

## Required Environment Variables (Names Only — Never Commit Values)
- `VITE_SUPABASE_URL` — Public Supabase project URL (browser + Express)
- `VITE_SUPABASE_PUBLISHABLE_KEY` — Public Supabase publishable key (browser + Express)
- `VITE_APP_URL` — Public canonical HTTPS origin (e.g. `https://the-fruit-cup.vercel.app`) for auth redirects
- `APP_URL` / `ALLOWED_ORIGINS` — Server-side canonical origin(s) for production CORS allow-list
- `SUPABASE_URL` — Server-side Supabase URL
- `SUPABASE_SERVICE_ROLE_KEY` — Server-only Supabase service-role key (required for webhooks, payment ledger writes, guest checkout, and admin staff invites)
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` — Phase 5 Razorpay test/live keys (server-only; use separate test keys in preview/local and live keys only in production after owner sign-off)
- `RAZORPAY_ENABLED_METHODS` — Comma-separated enabled payment methods (default `upi`)
- `PORT` — Express API port locally (defaults to `4000`)

## External Dashboard Checklist (Owner Action)
- **Supabase Auth -> URL Configuration:** Set Site URL and Redirect URLs (`https://<domain>/**`).
- **Vercel -> Environment Variables:** Set all public `VITE_*` and server-only keys across Production / Preview (keep Razorpay Test keys in Preview).
- **Razorpay Dashboard -> Webhooks:** Point HTTPS webhook to `https://<domain>/api/webhooks/razorpay` with `RAZORPAY_WEBHOOK_SECRET` and events `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed`.
