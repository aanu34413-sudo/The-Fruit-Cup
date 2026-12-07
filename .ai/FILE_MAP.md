# FILE_MAP.md — Repository Paths & Responsibilities

- `.env`, `.env.example`, `package.json`, `tsconfig.json`, `vite.config.ts`, `eslint.config.mjs`, `vitest.config.ts`, `playwright.config.ts`, `index.html`, `README.md`
- `supabase/schema.sql`, `supabase/migrations/20261205_customer_completion.sql`, `supabase/migrations/20261205_staff_panel.sql` — Base PostgreSQL schema + Customer Completion migration + Staff Panel & Audit migration
- `server/` — Node.js + Express API (`index.ts`, `supabase.ts`, `auth.ts`, `schemas.ts`, `routes/{store,admin,staff}.ts`)
- `src/utils/{supabase,currency,cart}.ts`, `src/hooks/{useProductLikes,useServerQuote}.ts` — Vite Supabase client, shared money/cart helpers, wishlist/like hook, and live cart quote hook
- `src/context/{AuthContext,CartContext}.tsx` — Supabase Auth state + persistent bag state with price-sync support
- `src/components/Layout.tsx`, `src/styles/{tokens,globals}.css` — Accessible layout & green/cream design tokens
- `src/pages/{HomePage,ProductDetailPage,CartPage,CheckoutPage,AccountPage,OrderReceiptPage,AdminPage,StaffPage}.tsx` — App pages
- `src/modules/auth/permissions.ts`, `src/modules/orders/state-machine.ts`, `src/modules/catalog/placeholders.ts` — Shared RBAC, order state machine, and placeholder definitions
- `tests/unit/*.test.ts` — Unit tests
