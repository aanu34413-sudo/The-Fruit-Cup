# BUGS_AND_ISSUES.md — Known Issues, Gaps & Conflicts

| ID | Priority | Category | Description & Evidence | Status |
|---|---|---|---|---|
| GAP-01 | P0 | Missing Business/Tax Input | City, country, shop address(es), GST registration status, GSTIN, tax rates, and invoice fields are not provided (`ref/PROJECT_OVERVIEW1` §2, §9, §12). | Open — awaiting owner |
| GAP-02 | P1 | Catalog Conflict | `ref/DESIGN1` centers on fruit parfaits, `ref/PROJECT_OVERVIEW1` confirms dry fruits + unspecified food/drinks, and `ref/The Fruit Cup Logo Badge.png` depicts a fresh cut-fruit cup. | **Resolved (`DEC-09`)**: Parfaits are one category alongside dry fruits, fresh fruit cups, and drinks. |
| GAP-03 | P1 | Palette Conflict | `ref/DESIGN1` uses berry-pink/coral (`#A83F55`/`#D96F73`), while `ref/PROJECT_OVERVIEW1` (§5) and the logo use green & cream with bright fruit accents. | **Resolved (`DEC-10`)**: Leafy green + warm cream primary palette with bright fruit accents. |
| GAP-04 | P1 | Missing Asset Reference | `ref/DESIGN1` references `fruit.jpg`, which is absent from `ref/` and workspace root. | Open — info |
| GAP-05 | P2 | Missing Fulfillment & Payment Config | Delivery zones/fees/hours/cutoffs, party-order lead time, branch inventory model, and UPI gateway provider are unspecified. | Open — awaiting owner |
| GAP-06 | P3 | Broad Unbounded Scope | Questionnaire answers `"all types"` / `"all"` for categories, customer features, and admin features require bounded v1 prioritization. | Open — awaiting owner |
| ENV-01 | P4 | Missing Local Tooling | `git`, `pnpm`, `python`, and `docker` are not installed on `PATH` (verified via PowerShell check on 2026-12-04). `git` is needed for version control/GitHub deployment. | Open — awaiting owner |
| GATE-01 | P0 | Historical Prompt vs Repo Mismatch | `[HISTORICAL]` Earlier Next.js+Prisma mismatch (`DEC-16`) was superseded by `DEC-17` (React + Vite + Express + Supabase). | **Resolved (`DEC-17`)** |
| DB-01 | P1 | Customer Gap-Completion Migration Pending | `supabase/schema.sql` is applied; additive migration `supabase/migrations/20261205_customer_completion.sql` (RLS tightening, `handle_new_user`, coupons, reviews, media, atomic checkout RPC) awaits owner execution in Supabase SQL Editor, plus `SUPABASE_SERVICE_ROLE_KEY` in `.env` for guest checkout/receipts. | Open — awaiting owner (`OPEN-05`) |
