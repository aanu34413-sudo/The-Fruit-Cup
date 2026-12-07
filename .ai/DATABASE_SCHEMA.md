# DATABASE_SCHEMA.md — Supabase PostgreSQL Schema

**Sources of Truth:** [`supabase/schema.sql`](file:///C:/The%20Fruit%20Cup/supabase/schema.sql) (initial base schema) + additive migrations [`supabase/migrations/20261205_customer_completion.sql`](file:///C:/The%20Fruit%20Cup/supabase/migrations/20261205_customer_completion.sql) (`DEC-18`) and [`supabase/migrations/20261205_staff_panel.sql`](file:///C:/The%20Fruit%20Cup/supabase/migrations/20261205_staff_panel.sql) (`DEC-19`).

## Tables
- **Auth, Roles & Staff Audit:** `public.profiles` (with `handle_new_user()` trigger on `auth.users`), `public.staff_profiles` (`assigned_branch_id`, `status`), `public.roles` (`super_admin`, `admin`, `order_staff`, `delivery_staff`), `public.user_roles`, `public.user_permission_overrides` (role-ceiling overrides), `public.audit_logs` (append-only, Admin read-only).
- **Catalog, Media & Inventory:** `public.branches`, `public.categories`, `public.products`, `public.product_variants`, `public.product_media` (additive gallery/variant images), `public.inventory_items` (direct reads restricted to admins; boolean `in_stock` exposed via `get_public_variant_availability()`).
- **Customer, Coupons, Reviews & Orders:** `public.customer_addresses`, `public.wishlist_items`, `public.coupons`, `public.coupon_redemptions`, `public.product_reviews` (`PENDING` moderation default, verified buyer RLS), `public.orders` (includes `discount_paise`, `coupon_code_snapshot`, `receipt_access_token_hash`, `delivery_staff_id`), `public.order_items`, `public.order_status_history`.
- **Settings:** `public.store_settings` (`id = 'default'`; direct reads restricted to admins; non-sensitive storefront flags exposed via `get_public_store_settings()`).
- **Transactional RPCs:** `public.create_customer_order(...)`, `public.get_order_receipt_by_token(...)`, and `public.staff_transition_order_status(...)` (atomic status, history, and audit log with `expectedFromStatus` guard).

## Data Policy
- Integer minor currency units (`*_paise`) for all money fields.
- Never store card details, plaintext receipt tokens, or secrets in database tables.
- Customer ownership enforced by RLS (`auth.uid() = user_id` / `customer_id`), Express validation, and hashed scoped receipt tokens (`receipt_access_token_hash`).
