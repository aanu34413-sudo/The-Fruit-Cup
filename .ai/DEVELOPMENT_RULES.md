# DEVELOPMENT_RULES.md — Project-Specific Rules

1. **No Assumptions on Business/Legal/Product Data:** Never invent prices, products, stock, nutrition/allergen claims, GST rules, business contact details, delivery promises, or provider credentials.
2. **Server Authority:** All authorization, pricing, taxes, stock checks, payment verification, and order state transitions must be enforced on the server.
3. **Payment Security:** Never store raw card details; verify UPI callbacks server-side with signature checks and idempotency keys; keep Cash on Pickup/Delivery as an explicit distinct method/state.
4. **Staff Least Privilege:** Limit staff PII access strictly to what is operationally needed for preparation or assigned delivery.
5. **Accessibility & Responsiveness:** Support keyboard navigation, screen readers, WCAG contrast targets, mobile + desktop layouts, and `prefers-reduced-motion` across Customer, Admin, and Staff panels.
6. **Phased Gating & Evidence:** Work in phase order (1 -> 6); update `.ai/` docs and `CURRENT_STATE.md` at every change/stopping point; never report a feature or test as complete without observed command/test evidence.
7. **Secrets Hygiene:** Keep all secrets and personal data out of source, `.ai/` files, logs, and screenshots.
