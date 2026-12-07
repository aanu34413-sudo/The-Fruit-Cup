# TESTING.md — Test Plan & Recorded Results

### 2026-12-05 — React + Vite + Express + Supabase Verification (Node `v26.14.0`, Windows)
- `npm run check` (`tsc --noEmit && eslint . && vitest run`) -> **Exited 0**:
  - `tsc --noEmit` -> 0 errors
  - `eslint .` -> 0 errors (2 `react-refresh` context-hook warnings)
  - `vitest run` -> `5 passed (5)` files, `16 passed (16)` tests (`order-state-machine.test.ts`, `permissions.test.ts`, `server-auth.test.ts`, `server-schemas.test.ts`, `staff-routes-security.test.ts`)
- `npm run build` (`tsc --noEmit && vite build`) -> **Exited 0** (`dist/` built in `1.45s`)
- Live dev server & browser verification (`http://localhost:5173`):
  - `GET /src/pages/AdminPage.tsx` -> contains `Add / Upload Image`, `Add Image`, `Add or Invite Staff Member`, `Remove Staff`, and `Save Permissions`
  - `POST /api/admin/upload` & `DELETE /api/admin/staff/u1` (unauthenticated) -> `401`
  - `GET /api/health` -> `200` (`"supabaseConfigured":true,"serviceRoleConfigured":false`)
  - Browser check on `/` and `/products/berry-yogurt-parfait`: verified uploaded product images (`Berry Yogurt Parfait`, `Mango Parfait`, `Almonds`) and interactive **Like / Liked** state + **Liked (1)** filter chip with zero console or failed network errors.
  - Browser check on `/staff`: verified HTTP `200`, `Staff Portal (Supabase Auth)` sign-in card, and zero console/network errors.
- Express production server check (`NODE_ENV=production PORT=4099 node node_modules\tsx\dist\cli.mjs server\index.ts` before `schema.sql` run):
  - `GET /api/health` -> `200` (`"supabaseConfigured":true,"serviceRoleConfigured":false`)
  - `GET /api/store/catalog` -> `200` (`"databaseConnected":false,"schemaMissing":true`)
  - `GET /` -> `200`, `GET /admin` -> `200`

### Pending Checks
- Live authenticated Admin E2E image upload + product display check in browser.
- Applying `SUPABASE_SERVICE_ROLE_KEY` and running live guest checkout E2E tests.
- Playwright browser suite (`npm run test:e2e`).
