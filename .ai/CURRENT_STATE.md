# CURRENT_STATE.md — Exact Stopping Point

**Last Updated:** 2026-12-07 (Phase 5 Code & Additive SQL Migration Authored — Pending Owner SQL Execution & Provider Env Keys)
**Current Phase:** Phase 5 Implemented (Awaiting SQL Migration Execution & Owner Test Keys / Legal Inputs)

## Completed
- Deployed Vite + Express serverless entry (`api/index.ts`, `vercel.json`) to GitHub (`main`) / Vercel (`https://the-fruit-cup.vercel.app`).
- Implemented Phase 5 backend & frontend architecture (with fail-closed guards until owner secrets & legal inputs are supplied):
  - **Razorpay Integration (`server/services/razorpay.ts`, `server/routes/store.ts`, `server/routes/webhooks.ts`, `CheckoutPage.tsx`):** Server-created Razorpay Orders (`POST /api/store/checkout`), HMAC-SHA256 signature verification + server-to-server payment fetch (`POST /api/store/payments/razorpay/verify`), raw-body `/api/webhooks/razorpay` mounted before `express.json()` with `webhook_events` deduplication, and `AUTHORIZED` vs `PAID` separation.
  - **Admin Payments & Refunds (`server/routes/admin.ts`, `AdminPage.tsx`):** `GET /api/admin/payments` (masked phone, read-only Razorpay status), `POST /api/admin/payments/:transactionId/refund` (`payments:refund` permission, refundable balance guard, idempotency key), and `GET/POST /api/admin/tax-rates`.
  - **GST, Shipping & Invoices (`server/services/taxAndShipping.ts`, `OrderReceiptPage.tsx`):** Deterministic integer-paise CGST+SGST / IGST & inclusive/exclusive calculator (stays `UNCONFIGURED` / `NON_TAX_RECEIPT` until legal seller details, GSTIN, state, and verified HSN/rates are configured), delivery zone/fee evaluator from `delivery_rules_json`, and printable `OrderReceiptPage`.
  - **Origin & CORS (`server/config/origin.ts`, `src/utils/appUrl.ts`, `server/index.ts`):** Canonical `VITE_APP_URL`/`APP_URL` redirect helper and production CORS origin allow-list.
  - **Additive Phase 5 SQL Migration:** [`supabase/migrations/20261207_phase5_payments_invoicing.sql`](file:///C:/The%20Fruit%20Cup/supabase/migrations/20261207_phase5_payments_invoicing.sql) authored (not executed).

## Remaining / Owner Dashboard Actions
1. Apply migrations in order in Supabase Dashboard -> SQL Editor (if not yet applied):
   - `supabase/migrations/20261205_customer_completion.sql`
   - `supabase/migrations/20261205_staff_panel.sql`
   - `supabase/migrations/20261207_phase5_payments_invoicing.sql`
2. Configure server-only secrets in Vercel & local `.env`: `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, plus `VITE_APP_URL` / `APP_URL`.
3. Configure Razorpay Dashboard webhook (`https://<your-domain>/api/webhooks/razorpay` for `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed`) and Supabase Auth URL Configuration (`https://<your-domain>/**`).
4. Enter owner/tax-professional confirmed legal seller details, GSTIN, state, HSN/SAC rates, and delivery rules before enabling GST tax invoicing or live payments.
