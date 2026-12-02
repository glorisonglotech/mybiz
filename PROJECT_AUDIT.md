# MyBiz — Current State & Technical Audit

Audit date: 2026-12-01
Auditor: engineering review of the checked-out repository (commit `09a2839`)
Scope: entire repository (85,207 lines of JS/JSX, 26 Mongoose models, 27 controllers, 33 route files, 102 client components, 58 pages).

Every finding below is marked **[VERIFIED]** (read directly in source) or **[ASSUMED]** (needs runtime/DB confirmation).

---

## 1. What MyBiz actually is today

| Area | Reality |
|---|---|
| Architecture | Two separate apps in one repo: React SPA (`client/`) + Express 5 API (`server/`), MongoDB, Socket.IO. Desktop shell via Electron. |
| Frontend | React 19, Vite 7, Tailwind 4, Radix UI, Recharts, react-router 7, PWA via Workbox. |
| Backend | Node 20+/22, Express 5, Mongoose 8, JWT (7-day), bcryptjs, Cloudinary uploads, Nodemailer, Twilio, Gemini/DeepSeek AI. |
| Data model | 26 collections. Every business record is keyed only by `userId`. |
| Tests | **None.** `server/package.json` previously returned exit 1 for `test`; four ad-hoc scripts at repo root (`test-*.js`) are manual probes, not a suite. |
| Deployment | `render.yaml` (backend), `netlify.toml` (frontend), GitHub Pages script, Electron build config. No CI pipeline that runs tests. |

## 2. Feature completion matrix

Legend: ✅ usable · 🟡 partial · ❌ broken/missing

| Module | State | Evidence |
|---|---|---|
| Auth (email/password) | ✅ | `authController.js` login/register/forgot/reset |
| Auth (OAuth GitHub/Google) | 🟡 | `authRoutes.js` has GitHub callback; client ID envs present; second provider unclear |
| Business onboarding / setup wizard | ❌ | no onboarding flow; `Business` model added this session |
| Multi-tenancy | ❌→🟡 | was completely absent; tenant foundation added 2026-12-01 |
| Dashboard | 🟡 | `dashboardController.js` (351 lines) + `dashboardAnalytics.js`; heavy client-side aggregation too |
| Customers (CRM) | 🟡 | `customer.js` is a *storefront login* model, not an SME customer ledger; unique email is global |
| Products | ✅ | `productController.js` scoped by `userId`; global-unique SKU conflicts across businesses |
| Inventory | 🟡 | `inventoryController.js` deducts stock on paid order; no stock ledger/audit trail |
| Orders | 🟡 | `orderController.js`; `items` is `Mixed` (untyped) — no price validation |
| Sales / POS | ❌ | no POS sale flow |
| Invoices | ❌→🟡 | schema lacked `items`/`total`, so line items were silently dropped; rewritten this session |
| Payments | 🟡 | M-Pesa STK push code exists (`paymentController.js`); no webhook signature verification, no reconciliation |
| Expenses | 🟡→✅ | was not tenant scoped and not validated; rewritten this session |
| Appointments | ✅ | `AppointmentController.js` |
| Team / RBAC | 🟡 | `roleMiddleware.js` roles + permissions; permission checks read DB but many routes never apply them |
| Reports | 🟡 | `reportRoutes.js`; inventory report read a non-existent `p.stock` field (fixed) |
| Analytics / AI insights | 🟡 | Gemini/DeepSeek calls; no grounding guarantee, no cost controls |
| Subscriptions / billing | ❌ | `subscriptionRoutes.js` exists; no payment collection, no plan enforcement |
| Audit logging | 🟡 | `activityLogger.js` batches to `UserActivity`; not tenant tagged; no tamper protection |
| Notifications (email/SMS) | 🟡 | Nodemailer + Twilio wired; no templates/retry/queue |
| Storefront + customer portal | 🟡 | separate customer auth, wishlist, bookings |
| KRA eTIMS / tax compliance | ❌ | nothing implemented |
| WhatsApp Business | ❌ | nothing implemented |

## 3. Verified defects (fixed this session unless stated)

| # | Severity | Defect | Status |
|---|---|---|---|
| 1 | Critical | `POST /api/auth/register` accepted `role` from the request body → anyone could create a `super_admin` | Fixed |
| 2 | Critical | `Invoice` schema had no `items`, `totalAmount` or `invoiceNumber`; Mongoose strict mode discarded them, so every invoice stored no line items and no total | Fixed |
| 3 | Critical | `GET /api/invoices/:id` and `DELETE /api/invoices/:id` had **no ownership filter** → IDOR on any tenant's invoices | Fixed |
| 4 | Critical | No tenant model at all; all data was one implicit shared business | Foundation added |
| 5 | High | `GET/PUT/DELETE /api/expenses/:id` unscoped → cross-account read/modify/delete | Fixed |
| 6 | High | Marking an invoice paid twice created duplicate income ledger rows | Fixed (idempotent payments) |
| 7 | High | No rate limiting, no security headers despite README claiming both | Fixed |
| 8 | High | Login returned 404 for unknown emails vs 401 for bad passwords → account enumeration | Fixed |
| 9 | High | Financial report summed orders **and** transactions as revenue (double counting) | Fixed |
| 10 | High | Inventory report used `p.stock` (undefined) → `NaN` inventory value | Fixed |
| 11 | Medium | Global 12-second splash screen on every load blocked the whole app | Fixed (1.2 s, once per session) |
| 12 | Medium | `deleteInvoice`/`deleteExpense` destroyed financial history with no restriction | Invoices with payments now locked |
| 13 | Medium | Passwords hashed at cost 10 in controller only; no model-level guarantee | Fixed for signup (12); other creation paths still call bcrypt manually |
| 14 | Medium | Global unique indexes on `Product.sku`, `Customer.email` prevent two businesses using the same SKU/email | Open |
| 15 | Medium | `Order.items` is `Mixed`; totals and prices not validated server-side | Open |
| 16 | Low | Production console logging of every request and full auth debug logs | Fixed (dev-only, path only) |
| 17 | Low | `Transaction` had no tenant field or index | Fixed |

## 4. Technical debt inventory

- **Duplicate financial paths**: `transactionController`, `paymentController`, `mpesaController`, `walletController` all write money rows with different rules. Only one of them (ledger service) enforces idempotency.
- **Three auth systems**: `User` (staff/admin), `Customer` (storefront), plus OAuth callbacks — three token shapes.
- **Dead code**: `server/services/storefrontPolling.js`, `webrtcSignaling.js`, `ngrok-stable-linux-amd64.zip` (35 MB binary in repo), root `test-*.js` scripts, `client/src/pages/dashboard/GraphsShowcase.jsx` and `GUIImplementation`.
- **Client bundle**: single 2.04 MB JS chunk (553 kB gzip) — no route-level code splitting.
- **Repository hygiene**: `documenttion/` (typo) with 20+ build artifacts; `pnpm-lock.yaml` at root while installs use npm; no lockfile for server/client.
- **No migrations**: schema changes are applied by hand; no versioned migration runner.
- **No observability**: no structured logs, no error tracker, no metrics.

## 5. Risk assessment

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Cross-tenant data leak on un-migrated modules | High | Severe | Tenant middleware + migration; remaining modules still `userId`-scoped |
| Financial misstatement | High | Severe | Server-side totals, ledger idempotency, tests (done for invoices) |
| M-Pesa money lost/missed | Medium | Severe | Webhook verification + reconciliation queue (**not implemented**) |
| KRA non-compliance | High | High | No eTIMS integration (**not implemented**) |
| Data loss (no backups) | Medium | Severe | Managed Atlas backup + tested restore runbook (**not done**) |
| Single-point deployment failure | Medium | High | Render single instance; needs health checks + rollback |

## 6. What was NOT verified

- No MongoDB instance is available on this machine, so **no database-backed flow was executed**: registration, tenant isolation, invoice creation/payment, expense ledger sync were tested only as unit logic plus code review.
- Client was built successfully but not clicked through.
- M-Pesa, email, SMS, AI and Cloudinary integrations were not exercised (no credentials).

## 7. Recommended implementation plan

1. **Stop the bleeding (done)** — auth escalation, IDOR, financial schema, headers, rate limits.
2. **Finish tenancy** — backfill (`npm run migrate:tenancy`), scope products/orders/customers/appointments, move unique indexes to `(businessId, key)`.
3. **Financial core** — order → invoice → payment → ledger consistency, refunds, credit notes.
4. **Kenya-first MVP** — M-Pesa C2B/STK with verified callbacks and reconciliation, KES tax handling, eTIMS decision.
5. **Commercial layer** — plans, limits, billing, grace periods.
6. **Operability** — CI with tests, error tracking, backups, restore drill.
7. **UX** — onboarding wizard, empty/skeleton states, mobile navigation.

Details, priorities and dates live in `PRODUCT_ROADMAP.md`.
