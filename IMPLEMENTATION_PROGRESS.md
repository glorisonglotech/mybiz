# MyBiz — Implementation Progress

## Session 5 — 2026-12-08

### Completed

**Audit & hardening (POS + tenancy verification pass)**
- `server/package.json` test script fixed (`node --test tests/*.test.js`); all 4 suites run, **49/49 POS tests pass**.
- `verifyApi.js` extended with 6 POS checks (bootstrap, client-role 403, cash sale totals/stock, idempotency replay, receipt+reports) and its stale order checks rewritten for the server-authoritative order API. **18/18 checks pass**.
- **RBAC bug fixed**: `User.permissions.canUsePOS` schema default was `true`, materialising on every user and overriding the `client` role's `false` default — client accounts could open the POS terminal. Now `false` (fail-closed); registration already sets explicit role permissions.
- **Order payment bug fixed**: `updateOrderStatus` set `paymentStatus='Paid'` before calling `completeOrderPayment`, tripping its idempotency guard so ledger entries, stock deduction and notifications were silently skipped. The transition is now delegated to `completeOrderPayment`.
- **Tenant pricing gap fixed**: `priceOrderItems` matched products by `userId` only, so staff could not price products created by colleagues. Now scopes by `businessId` with `userId` fallback; both callers (`orderController`, `publicRoutes` storefront) pass the tenant id.
- Dead commented-out `mockLocations` block removed from `Locations.jsx`.

**Subdomain storefronts**
- `GET /api/public/storefront?subdomain=` resolves a tenant to its store context (name, inviteCode, url, contact, currency, tax) via `req.tenant` or explicit subdomain; suspended stores are refused.
- `client/src/lib/tenant.js`: host→subdomain detection mirroring `tenantFromHost` (incl. `*.localhost` dev), `fetchTenantStorefront`, `tenantStorefrontUrl`.
- `TenantStorefront.jsx` + `ClientStorefront` `inviteCode` prop: on a tenant host, `/` and unknown paths render the store; `/client/*` auth routes keep working.
- E-commerce invite link now points at the tenant storefront (`{sub}.mybiz.com/client/signup/{code}`) via `/api/tenant/addresses`, falling back to the platform origin. `openStore` fixed to use the real `/client/store/:code` route.
- Signup form gained an optional store-address field with debounced `/api/tenant/check-subdomain` availability feedback; registration already accepts `subdomain`.

### Tested (this session)

| Check | Result |
|---|---|
| `cd server && npm test` | **49/49 pass**, exit 0 |
| `cd server && npm run verify` | **18/18 checks**, exit 0 |
| `cd client && npm run build` | **exit 0**, built in ~41 s |

### Follow-up fixes (same session)

- **CORS**: `Idempotency-Key` added to `allowedHeaders` — POS checkout was blocked at preflight.
- **Invite links in dev**: `tenantStorefrontUrl` now detects loopback hosts (`localhost`, `*.localhost`, `127.0.0.1`) and generates `https://{sub}.localhost:{port}` instead of `mybiz.com`.
- **Receipt modernised**: `ReceiptDialog` preview rebuilt as a modern digital receipt (brand header band, PAID/PENDING/OFFLINE status pill, itemised rows, highlighted total, payment rows with method chips); thermal print/PDF unchanged except an added Status line.
- **Message notifications**: customer→business messages now persist bell notifications for the owner **and** admin/manager staff (`notifyBusinessStaff` in `services/notifications.js`), on both the REST and Socket.IO paths; owner replies now persist a notification for the customer too (previously socket-only, lost on reload).

### Still not verified

- Subdomain storefront exercised only at build level; needs a browser pass on `*.localhost` and wildcard DNS in staging.
- POS manual smoke (physical scanner, thermal printer, real M-Pesa sandbox) not performed — covered by integration tests only.
- Storefront chat notification verified by code path only; needs a live two-browser check.

## Session 4 — 2026-12-02

### Completed

**Release verification suite (`server/scripts/verifyApi.js`, `npm run verify`)**
- Boots the real Express app on an ephemeral port against an in-memory MongoDB, with Socket.IO initialised.
- 12 checks: health, tenant provisioning and role-escalation refusal at signup, all five roles authenticate, client role gets 403 on `POST /api/team`, team stats, unauthenticated 401s, product creation, paid-order stock deduction (10 → 7), invoice numbering and 16% VAT (2507.34), audit-log persistence, unauthenticated Socket.IO rejection, and `new_order` delivery to a second admin.
- Exits 0 only when every check passes; teardown closes sockets and keep-alive connections so it cannot hang.

**Bugs found by the suite (both real, both fixed)**
- **Audit logging never persisted anything.** `services/activityLogger` writes `metadata.device` as an object, but `models/userActivity` typed it as a `String`. Mongoose 8 `insertMany` silently drops invalid documents, so the logger printed “Logged N activities” while writing zero rows. Schema corrected and `throwOnValidationError: true` added so future mismatches fail loudly.
- **`/api/team/stats` did not exist** although `client/src/lib/apiHelpers.js` calls it. Implemented as a tenant-scoped aggregation (`totalEmployees`, `activeEmployees`, `monthlyPayroll`, `departments`) declared before `/:id`.

**Authorization**
- `requireBusinessRole(['super_admin','admin','manager'])` now guards team create/update/delete, location create/update/delete/seed and all purchasing mutations. Read endpoints stay available to every member of the business.

**Operational**
- `server/server.js` handles `SIGINT`/`SIGTERM`: stops accepting connections, closes Socket.IO, closes the Mongo connection, 10 s forced-exit guard.
- `scripts/createAdmin.js` rewritten. It previously defined its own schema with roles `owner`/`superadmin`, which the application enum rejects, so the bootstrapped account could never pass authorization. It now uses the real `User` model, bcrypt, and `ensureBusinessForUser`.
- `server/package.json` `main` was `sever.js`; corrected, and `verify` script added.
- `client/public/_redirects` added for Netlify SPA routing.

**No fabricated data in the storefront**
- `ClientStorefront.jsx` shipped a 15-entry hardcoded service catalogue and a 6-entry product catalogue that rendered whenever a real store was empty or a request failed. Both removed: only API data is rendered, with the existing empty states. Fabricated rating defaults and the 100-point “Rewards & Loyalty” card were removed too.

### Tested (this session)

| Check | Result |
|---|---|
| `cd server && npm run verify` | **12/12 checks**, exit 0 |
| `cd server && npm test` | **31/31 pass**, exit 0 |
| `cd client && npm run build` | **exit 0**, built in 46.7 s (one pre-existing chunk-size warning) |
| Audit-log check | fails before the schema fix, passes after |

### Still not verified

- Everything above ran against an in-memory database. No migration has been run on a real/staging cluster.
- The storefront changes type-check at build time but were not exercised in a browser.
- No payment-provider sandbox credentials were available, so M-Pesa/Stripe/PayPal callbacks were not exercised end to end.

## Session 3 — 2026-12-02

### Completed

**Tenant isolation extended to team, locations, services, purchasing and wallet**
- `TeamMember`, `Location`, `Service`, `Supplier`, `PurchaseOrder` and `Wallet` gained `businessId` plus compound indexes (`{businessId, status}`, `{businessId, name}`, `{businessId, isActive}`, `{businessId, orderNumber}`).
- `requireTenant` now guards `/api/team`, `/api/locations`, `/api/services`, `/api/purchasing` and `/api/wallet`; every controller filter is `{ businessId: req.businessId }` instead of `{ userId }`. Cross-tenant reads, updates and deletes return 404.
- `PurchaseOrder.orderNumber` is unique **per business** (was globally unique). Numbering restarts at `PO-000001` for each business, with a bounded retry if a concurrent request wins the number.

**Correctness and validation**
- Services validate `availableTeamMembers` / `locations` against business ownership; foreign or malformed ids are rejected with 400 instead of being stored and later `populate()`d (previously a cross-tenant read vector).
- Purchase-order totals are recomputed from items server side; a client-supplied `totalPrice` / `totalAmount` is ignored. Quantities must be positive, unit prices non-negative.
- Mass-assignment guard on team, location, supplier and purchase-order updates: `businessId`, `userId`, `orderNumber`, `supplierName` and the approval trail are never client-writable.

**Bug fixed (found by the new tests)**
- `walletController.deposit/withdraw/transfer` saved the balance and *then* called `getIO()` unguarded. With Socket.IO uninitialised the request returned 500 after the money moved — a retry would double-apply the movement. Emission now goes through `safeEmit` and can never fail the operation.

**Migrations**
- `migrateTenancy.js` now backfills `TeamMember`, `Location`, `Service`, `Wallet`, `Supplier` and `PurchaseOrder`.
- `migrateInvoiceStatus.js` drops both legacy global unique indexes: `products.sku_1` and `purchaseorders.orderNumber_1`.

### Tested (this session)

| Check | Result |
|---|---|
| `cd server && npm test` | **31/31 pass**, exit 0 |
| Team member create is tenant stamped; second business sees `[]` and gets 404 on read | pass |
| Location create is tenant stamped; second business sees `[]` and gets 404 on read | pass |
| Service list isolated; foreign delete → 404; referencing another tenant's location → 400 | pass |
| Same supplier name/email registrable by two businesses; supplier list isolated | pass |
| Purchase-order totals recomputed (bogus `totalPrice` ignored → 6500); `PO-000001` in both businesses | pass |
| Purchase order read/approve by another business → 404; other business's supplier rejected → 404 | pass |
| Wallet stamped with `businessId`; deposit 1500 then second business balance 0 | pass |
| Unauthenticated `/api/team`, `/api/locations`, `/api/services`, `/api/purchasing/orders`, `/api/wallet` → 401 | pass |
| `node --check` on every changed/created file | pass |

### Still not verified

- The new migrations were syntax-checked only; **no real database was migrated** (the memory server lives inside the test process).
- Wallet reads remain **user** scoped (`userId` is unique per wallet and a user maps to exactly one business), so they are tenant safe but not yet business shared; the schema now carries `businessId` for when a business has several users.
- Support tickets, conversations/messages and the storefront customer login still resolve by `userId`/email without a tenant and are untouched.
- The client was not re-run in a browser against these endpoints.

### Files changed in session 3

```
server/models/team.js, location.js, service.js, wallet.js, supplier.js,
  purchaseOrder.js                            (businessId + indexes)
server/controllers/teamController.js          (rewritten, tenant scoped)
server/controllers/locationController.js      (rewritten, tenant scoped, seed fixed)
server/controllers/serviceController.js       (rewritten, tenant scoped, ref validation)
server/controllers/purchasingController.js    (rewritten, tenant scoped, totals)
server/controllers/walletController.js        (businessId stamping, safeEmit)
server/routes/teamRoutes.js, locationRoutes.js, serviceRoutes.js,
  purchasingRoutes.js, walletRoutes.js        (requireTenant)
server/scripts/migrateTenancy.js              (6 more collections)
server/scripts/migrateInvoiceStatus.js        (legacy PO index)
server/tests/api.integration.test.js          (+3 tests, 31 total)
```

### Next exact tasks

1. Run both migrations with `--dry-run` on a staging copy, then apply.
2. Tenant-scope support tickets and conversations/messages (resolve the business from the user and stamp `businessId`; message routes also serve storefront customers).
3. Storefront customer identity: resolve the tenant from the invite code at login, then switch `Customer.email` to `(businessId, email)` unique.
4. MongoDB transactions for invoice + ledger writes (requires a replica set).
5. CI workflow running `npm test` in `server/` and `npm run build` in `client/`.

---

## Session 2 — 2026-12-01 (continued)

### Completed

**Testability**
- Extracted the Express app into `server/app.js` (`createApp()`); `server.js` is now a thin bootstrap owning the database, sockets, ngrok and memory monitoring. The real middleware chain can be exercised by supertest.
- Added `supertest` + `mongodb-memory-server` as dev dependencies.

**Tenant isolation completed for the operational core**
- `Product`, `Order`, `Appointment` and `Customer` models gained `businessId`.
- `requireTenant` applied to product, inventory, order and appointment routes; controllers now filter and stamp `businessId` instead of `userId` (products, inventory, orders, appointments, public storefront bookings inherit the inviter's business).
- `{ businessId, userId }` are stripped from client payloads on update (mass-assignment guard).
- Products: `sku` is unique per business via `(businessId, sku)` instead of globally unique.

**Bug found by the new tests**
- `models/wallet.js` declared `userId` as `unique: true` **and** added `index({ userId: 1 })`, producing an index-name conflict (`userId_1` unique vs non-unique) that breaks index builds at startup. Removed the duplicate declaration.

**Migrations**
- `scripts/migrateInvoiceStatus.js`: maps legacy `Paid/Unpaid/Pending` → `unpaid/partial/paid/void`, synthesises a line item for legacy invoices, backfills `amountPaid`/`balanceDue`/`invoiceNumber`/`dueDate`, and drops the legacy global unique `sku_1` product index. `--dry-run` supported.

### Tested

| Check | Result |
|---|---|
| `npm test` (unit + integration) | **28/28 pass** |
| Integration: signup cannot self-assign `super_admin`; tenant provisioned | pass |
| Integration: duplicate email 409, short password 400 | pass |
| Integration: login does not reveal account existence | pass |
| Integration: invoice totals (2×650 + 3×320.5, −100, +16% VAT = 2507.34), partial → paid, balance tracking | pass |
| Integration: replayed M-Pesa reference → 409; overpayment → 400 | pass |
| Integration: paid invoice cannot be edited or deleted (409) | pass |
| Integration: ledger revenue counted exactly once (2507.34) and matches `/api/financial-summary` | pass |
| Integration: expense created → ledger expense → summary profit 1007.34 → deleted → expenses 0 | pass |
| Integration: second business gets 404 on victim invoice read/pay/delete and an empty list and 0 revenue | pass |
| Integration: same SKU usable by two businesses (201/201), duplicate inside one business → 409, product list isolated | pass |
| Integration: unauthenticated calls to invoices/expenses/products/orders/financial-summary → 401 | pass |
| `node --check` on all new/changed files | pass |

These integration tests run against a real MongoDB (in-memory binary) over real HTTP with the production middleware chain (helmet, CORS, rate limits, JWT, tenant resolution).

**Re-verified 2026-12-02** (the 2026-12-01 run was cut off when the machine went offline):

| Check | Result |
|---|---|
| `cd server && npm test` | **28/28 pass**, exit 0 (41.6 s) |
| `NODE_ENV=production PORT=5199 node server.js` | boots cleanly, all routes and sockets registered |
| `GET /api/health` | `503` `{"status":"degraded","database":{"status":"disconnected"}}` — correct contract when no database is reachable |
| Mongo index build at startup | no `userId_1` conflict (the wallet fix holds) |

Pre-existing, unrelated to these changes: Mongoose logs "duplicate schema index" warnings for `liveSession.sessionId` and `liveSession.accessLink` (declared both inline and via `schema.index()`). Harmless but worth cleaning up.

### Still not verified

- **No database-backed flow has been run against a real deployment database**; only the in-test memory MongoDB.
- Migrations were syntax-checked but **not executed against real data** (no external database here; the memory server is created inside the test process). Run `migrateTenancy --dry-run` on a staging copy first.
- Customers: the model has `businessId`, but storefront **login still resolves by email alone**, so `Customer.email` remains globally unique. Resolving login per tenant needs an invite/tenant context in the storefront auth flow.
- Team, locations, services, wallet, purchasing, support and messaging are still `userId` based.
- Client not re-run against changed endpoints in a browser.

### Files changed in session 2

```
server/app.js                                  (new — app factory)
server/server.js                               (thin bootstrap)
server/models/product.js                       (businessId, per-tenant SKU)
server/models/order.js                         (businessId + indexes)
server/models/appointment.js                   (businessId + index)
server/models/customer.js                      (businessId)
server/models/wallet.js                        (index conflict fix)
server/controllers/productController.js        (rewritten, tenant scoped)
server/controllers/orderController.js          (tenant scoped, ledger via service)
server/controllers/inventoryController.js      (tenant scoped)
server/controllers/AppointmentController.js    (tenant scoped)
server/routes/productRoutes.js                 (requireTenant)
server/routes/orderRoutes.js                   (requireTenant)
server/routes/appointmentRoutes.js             (requireTenant)
server/scripts/migrateInvoiceStatus.js         (new)
server/tests/api.integration.test.js           (new — 10 DB-backed tests)
server/package.json                            (supertest, mongodb-memory-server)
```

### Next exact tasks

1. Run `node scripts/migrateTenancy.js --dry-run` then `node scripts/migrateInvoiceStatus.js --dry-run` against a staging copy; fix any surprises; then apply.
2. Extend integration tests to products → order → stock deduction, and to appointments.
3. Add `businessId` to Team/Location/Service/Wallet/Purchasing and scope them.
4. Storefront customer login: resolve tenant from invite code and make `(businessId, email)` unique.
5. MongoDB transactions for invoice + ledger writes (requires a replica set).
6. CI workflow running `npm test` in `server/` and `npm run build` in `client/`.

---

## Session 1 — 2026-12-01

### Completed

**Audit & documentation**
- Full codebase review (85k LOC) with verified/assumed classification.
- Created `PROJECT_AUDIT.md`, `ARCHITECTURE.md`, `SECURITY_REPORT.md`, `PRODUCT_ROADMAP.md`, `IMPLEMENTATION_PROGRESS.md`, `RELEASE_CHECKLIST.md`, `docs/DESIGN_SYSTEM.md`.

**Security (critical)**
- `POST /api/auth/register` no longer accepts `role` from the client; signup creates a business **owner** only. Password min 8, email validation, 409 on duplicates, bcrypt cost 12.
- Login no longer reveals whether an email exists (404 → 401).
- `helmet` security headers; global rate limit (600/15 min) and stricter auth limit (20/15 min); `trust proxy`.
- Production error responses no longer leak internals; request logging dev-only and query-string-free.
- Added `/api/health` (503 when the database is unavailable).

**Multi-tenancy foundation**
- New `Business` model (tenant root: currency, timezone, VAT, plan state, atomic invoice sequence).
- `User.businessId`; `services/tenancy.js` with idempotent lazy provisioning for legacy users.
- `middlewares/tenantMiddleware.js`: `requireTenant` (server-derived tenant, blocks suspended accounts) and `requireBusinessRole`.
- Tenant scoping applied to invoices, expenses, transactions.
- `npm run migrate:tenancy` backfills businesses and `businessId` (`--dry-run` supported).

**Financial integrity**
- Rewrote `Invoice` schema: typed line items, subtotal, discount, tax, totals, amount paid, balance, payments, per-business numbering and indexes.
- `services/invoiceMath.js`: integer-cent arithmetic, half-up rounding, validation, payment state derivation, overpayment and replay protection.
- `services/financialLedger.js`: idempotent ledger writes keyed on `(businessId, reference, type)`.
- Rewrote `invoiceController` (tenant scope, server-side totals, `PUT /:id/payments`, idempotent `mark-paid`, deletes blocked once paid) and `expenseController` (validation, ledger sync, scoped deletes).
- Rewrote `transactionController`: engine-side `$sum` aggregation, numeric totals returned alongside formatted strings, protected fields stripped on update.
- Fixed double-counted revenue in `reportRoutes` financial report and `NaN` inventory valuation (`p.stock` → `stockQuantity`).

**UX**
- Splash screen reduced from a forced 12 s on every load to 1.2 s once per browser session.

**Tests**
- `server/tests/invoiceMath.test.js` (13 tests) and `server/tests/authorization.test.js` (5 tests) using `node:test` — no new test dependencies. `npm test` wired.

### Tested

| Check | Result |
|---|---|
| `cd server && npm test` | 18/18 pass |
| `node --check` on all 20 changed/created server files | pass |
| Server boot with `NODE_ENV=production` | starts, routes registered |
| `GET /api/health` | `503 degraded` (no MongoDB on this machine) |
| `GET /api/invoices`, `/api/financial-summary` unauthenticated | `401` |
| Security headers over HTTP | HSTS, `X-Content-Type-Options`, `X-Frame-Options` present |
| `cd client && npm run build` | success (2.04 MB main chunk; pre-existing size warning) |

### NOT tested (explicit)

- No MongoDB is available locally, so **no database-backed flow was executed**: registration → business provisioning, tenant isolation between two accounts, invoice creation/payment/ledger, expense ledger sync.
- Client was built, **not clicked through**; no browser check of the splash change.
- M-Pesa, email, SMS, Cloudinary and AI integrations were not exercised.

### Known regressions / compatibility notes

- Signature change: `GET /api/invoices` and `GET /api/expenses` return arrays (unchanged shape) with `X-Total-Count`; item shapes are richer (new `totalAmount`, `balanceDue`, `payments` fields). Existing pages that read `totalAmount`/`paymentStatus` still work.
- Invoice `paymentStatus` enum changed from `Paid/Unpaid/Pending` to `unpaid/partial/paid/void`. **Existing invoice rows in a real database need a data migration** (`Paid→paid`, `Unpaid/Pending→unpaid`). Not yet scripted.
- Legacy clients posting a flat `totalAmount` are converted into a single line item.
- `transactionController.createTransactionFromInvoice/Expense` were removed; the ledger service replaces them.

### Files changed

```
server/models/business.js                      (new)
server/models/invoice.js                       (rewritten)
server/models/expense.js                       (modified: businessId + index)
server/models/transaction.js                   (modified: businessId + indexes)
server/models/user.js                          (modified: businessId)
server/services/invoiceMath.js                 (new)
server/services/tenancy.js                     (new)
server/services/financialLedger.js             (new)
server/middlewares/tenantMiddleware.js         (new)
server/controllers/invoiceController.js        (rewritten)
server/controllers/expenseController.js        (rewritten)
server/controllers/transactionController.js    (rewritten)
server/controllers/authController.js           (modified)
server/routes/invoiceRoutes.js                 (rewritten)
server/routes/expenseRoutes.js                 (rewritten)
server/routes/financialRoutes.js               (rewritten)
server/routes/authRoutes.js                    (modified)
server/routes/reportRoutes.js                  (modified)
server/server.js                               (modified)
server/scripts/migrateTenancy.js               (new)
server/tests/invoiceMath.test.js               (new)
server/tests/authorization.test.js             (new)
server/package.json                            (test + migrate scripts; helmet, express-rate-limit)
client/src/App.jsx                             (splash)
PROJECT_AUDIT.md, ARCHITECTURE.md, SECURITY_REPORT.md,
PRODUCT_ROADMAP.md, IMPLEMENTATION_PROGRESS.md, RELEASE_CHECKLIST.md,
docs/DESIGN_SYSTEM.md                          (new)
```

### Next exact tasks (in order)

1. **Invoice status data migration**: map legacy `Paid/Unpaid/Pending` to the new enum; add to `scripts/migrateTenancy.js` or a new `migrateInvoiceStatus.js`; run against a seeded local database.
2. **Tenant-scope Products, Orders, Customers, Appointments, Team**: replace `{ userId }` filters with `{ businessId }` from `requireTenant`; convert unique indexes to `(businessId, sku)` and `(businessId, email)`; extend the migration script.
3. **Integration tests with a real database**: add `mongodb-memory-server` + `supertest`; cover register → business → invoice → payment → summary, and two-account isolation returning 404/empty.
4. **Order financial validation**: replace `items: Mixed` with a typed schema and recompute totals server-side; make stock deduction and order payment idempotent via the ledger.
5. **Start the dev server and verify the client still wires up correctly against the new invoice/expense response shapes** (needs MongoDB + `server/.env`).
6. Then proceed to roadmap Days 1–30 items (PDF invoices, CI, error tracking, onboarding wizard, mobile nav).
