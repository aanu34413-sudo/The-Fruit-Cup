# CURRENT_STATE.md — Exact Stopping Point

**Last Updated:** 2026-12-05 (Phase 3 / `.ai/` Phase 4 Staff Panel & Management System Implemented per `DEC-19`)
**Current Phase:** Customer & Staff Panels Code Complete — Pending SQL Migrations Execution (`20261205_customer_completion.sql` & `20261205_staff_panel.sql`) & Phase 5 (Razorpay UPI / GST / Delivery Rules)

## Completed
- Completed Customer Website Audit & Gap-Completion (`DEC-18`) and Staff Panel & Management System (`DEC-19`).
- Authored separate additive SQL migrations (ready for owner execution in Supabase Dashboard -> SQL Editor):
  - [`supabase/migrations/20261205_customer_completion.sql`](file:///C:/The%20Fruit%20Cup/supabase/migrations/20261205_customer_completion.sql)
  - [`supabase/migrations/20261205_staff_panel.sql`](file:///C:/The%20Fruit%20Cup/supabase/migrations/20261205_staff_panel.sql) (`is_active_staff_role`, `user_permission_overrides`, append-only `audit_logs`, narrowed staff RLS on orders/items/history, atomic `staff_transition_order_status` RPC).
- Hardened RBAC, transition boundaries, and auth (`src/modules/auth/permissions.ts`, `src/modules/orders/state-machine.ts`, `server/auth.ts`): `orders:assign_delivery` split, role-ceiling `resolveEffectivePermissions`, role-specific `canRoleTransitionOrderStatus`, and `staff_profiles.status === 'active'` suspension check.
- Built Express `/api/staff/*` routes (`server/routes/staff.ts`: `GET/PATCH /me`, `GET /orders`, `PATCH /orders/:id/status`, `GET /deliveries`, `PATCH /deliveries/:id/status`) and Admin staff/delivery-assignment endpoints (`server/routes/admin.ts`: `POST /staff`, `PATCH /staff/:userId`, `PATCH /orders/:id/assign-delivery`, `auditLogs`, last-admin guard).
- Built role-aware `/staff` workspace ([`StaffPage.tsx`](file:///C:/The%20Fruit%20Cup/src/pages/StaffPage.tsx)) and extended [`AdminPage.tsx`](file:///C:/The%20Fruit%20Cup/src/pages/AdminPage.tsx) Staff & Orders tabs (including `DELETE /api/admin/staff/:userId` soft access revocation, duplicate active staff `409` guard, pending/saved permission overrides UI, branch assignment, Suspend/Remove confirmation dialogs, and self-lockout explanation).
- Verified `npm run check` (`tsc --noEmit` 0 errors, `eslint .` 0 errors / 2 context warnings, `vitest run` 5 test files / 16 tests passed), `npm run build` (`vite build` -> `dist/` in `1.45s`), and live Vite/Express endpoints (`401` on unauthenticated `DELETE /api/admin/staff/u1`, updated `AdminPage.tsx` served at `http://localhost:5173`).

## Remaining
- Owner executes `supabase/migrations/20261205_customer_completion.sql` and `supabase/migrations/20261205_staff_panel.sql` in Supabase Dashboard -> SQL Editor (and optionally sets `SUPABASE_SERVICE_ROLE_KEY` in `.env` for one-click staff email invites & guest checkout).
- Phase 5: Razorpay UPI, GST tax rates, and delivery zone rules.
- Phase 6: Full Playwright E2E, security review, staging preview, and deployment.

## Blockers
1. **Pending Migrations & Service Key (`OPEN-05`):** Staff invite emails (`auth.admin.inviteUserByEmail`) and non-admin staff status transitions require either applying `20261205_staff_panel.sql` (for RPC/audit_logs/overrides) or setting `SUPABASE_SERVICE_ROLE_KEY` in `.env`.
2. **P0–P2 Business Rules (`OPEN-01`–`OPEN-04`):** City/country, shop addresses, GST rates, delivery rules, and coupons/promotions remain owner-managed in Admin Settings/DB.

## Precise Next Action
1. Paste and run `supabase/migrations/20261205_customer_completion.sql` and then `supabase/migrations/20261205_staff_panel.sql` in Supabase Dashboard -> SQL Editor.
2. Confirm when ready to begin **Phase 5 (Razorpay UPI, GST tax calculation, and delivery zone fees)**.
