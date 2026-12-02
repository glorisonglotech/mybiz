# MyBiz — Security Assessment

Date: 2026-12-01 · Basis: OWASP Top 10 (2021) + OWASP ASVS Level 1 review of source code.

> **Scope statement:** this is a code review, not a penetration test. No dynamic scanning, fuzzing or third-party audit was performed. MyBiz must not be described as "penetration tested" or "enterprise secure" on the basis of this document.

## 1. Findings

### S-01 · Privilege escalation at registration — CRITICAL — FIXED
`registerUser` read `role` from `req.body` and persisted it.
**Reproduction:** `POST /api/auth/register {"name":"x","email":"a@b.co","password":"123456","role":"super_admin"}` → full admin account.
**Fix:** role is server-assigned (`admin` = business owner of a newly provisioned tenant); permissions come from `setDefaultPermissions(role)`. Password minimum raised to 8, email validated, duplicate email returns 409.

### S-02 · Cross-account invoice access (IDOR) — CRITICAL — FIXED
`getInvoiceById` used `findById`, `deleteInvoice` used `findByIdAndDelete`; `updateInvoice` scoped by `userId` only.
**Reproduction:** authenticated user calls `GET /api/invoices/<other-user-id-invoice>`.
**Fix:** all invoice queries filter `{ _id, businessId }` from `requireTenant`; deletes are blocked once money is recorded.

### S-03 · Cross-account expense access (IDOR) — HIGH — FIXED
`getExpenseById`, `updateExpense`, `deleteExpense` were unscoped.
**Fix:** tenant-scoped queries; restricted fields (`businessId`, `userId`) cannot be mass-assigned.

### S-04 · Missing tenant boundary — CRITICAL — FIXED
No `Business`/tenant concept existed. Any query bug becomes a cross-business leak.
**Fix:** `Business` model, `User.businessId`, `requireTenant` middleware, tenant-scoped invoices, expenses, transactions, products, inventory, orders and appointments; backfill script.
**Verified:** integration tests prove a second business receives 404 on read/pay/delete of another tenant's invoice, an empty list, zero revenue, and isolated product lists.
**Remaining:** support tickets, conversations/messages and the storefront customer login are still not tenant scoped. Team, locations, services, wallet, purchasing, products, orders and appointments are now `businessId` scoped (session 3); see S-17–S-19 for the fixes that came with it.

### S-05 · Financial records silently discarded — CRITICAL — FIXED
Invoice schema lacked `items` and `totalAmount`; Mongoose strict mode dropped them, so invoices stored nothing usable and reports read `undefined`.
**Fix:** explicit item sub-schema, stored totals, atomic invoice numbering, server-side recomputation.

### S-06 · Duplicate financial transactions — HIGH — FIXED
`mark-paid` and status edits created a new income `Transaction` every call.
**Fix:** `applyPayment` rejects replay by reference; ledger writes are idempotent on `(businessId, reference, type)`.

### S-07 · No rate limiting / no security headers — HIGH — FIXED
README claimed both; neither existed.
**Fix:** `helmet` + global and auth limiters; verified over HTTP (`Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options` present; protected routes return 401).

### S-08 · Account enumeration on login — HIGH — FIXED
Unknown email → `404 User not found`; wrong password → `401`. This leaks registered addresses.
**Fix:** both paths return `401 Invalid credentials`.

### S-09 · Verbose errors and logging — MEDIUM — FIXED
Global handler returned `err.message` in production; auth middleware logged emails and token IDs per request.
**Fix:** production returns a generic message; request logging is development-only and strips query strings.

### S-10 · No password reset throttling / no session invalidation — MEDIUM — PARTIAL
`forgot-password` is now rate limited. Reset does not invalidate existing JWTs and there is no refresh-token rotation.
**Recommendation:** add `passwordChangedAt` and reject tokens issued before it; shorten access-token TTL with refresh rotation.

### S-11 · Global unique indexes break tenant isolation — MEDIUM — PARTIALLY FIXED
`Product.sku` was globally unique (two businesses could not share a SKU, and existence could be probed). Now `(businessId, sku)` compound unique; migration drops the legacy `sku_1` index. `PurchaseOrder.orderNumber` was also globally unique; it is now unique per business as `(businessId, orderNumber)` and the legacy `orderNumber_1` index is dropped by the same migration. `Customer.email` remains globally unique because storefront login resolves by email without tenant context.
**Recommendation:** resolve the storefront tenant from the invite code first, then move to `(businessId, email)`.

### S-12 · Payment callbacks unverified — HIGH — OPEN
`paymentController.js` / `mpesaController.js` accept callbacks without Safaricom signature/IP validation and without replay protection. Callback URL defaults to a placeholder domain.
**Recommendation:** validate source, verify against Daraja acknowledgement, store `CheckoutRequestID` once, reconcile against statement. **Do not** advertise M-Pesa as production ready until done.

### S-13 · File upload validation — MEDIUM — OPEN
Cloudinary/multer paths accept uploads with no explicit MIME/type/size policy review; `server/uploads` is served statically.
**Recommendation:** allowlist MIME types, cap size, serve via signed URLs, strip EXIF.

### S-14 · JWT handling — MEDIUM — OPEN
Single 7-day token, secret from env, no issuer/audience claims, no revocation list.

### S-15 · CORS permissive in development — LOW — ACCEPTED
`NODE_ENV === 'development'` allows any origin. Production uses an explicit allowlist (plus `CLIENT_URL`/`FRONTEND_URL`), which must be set correctly in Render.

### S-16 · No CSRF concern for API — LOW — N/A
Auth is a bearer token in `localStorage`, not a cookie, so CSRF does not apply; the trade-off is XSS token theft. Moving to `httpOnly` cookies + CSRF tokens is the stronger design.

### S-17 · Services could reference another tenant's data — MEDIUM — FIXED
`POST/PUT /api/services` stored `availableTeamMembers` / `locations` ids exactly as supplied, and reads `populate()`d them. Any authenticated user could therefore attach another business's location or team member to their own service and read the populated fields.
**Fix:** ids are validated against `(businessId)` ownership; anything foreign (or malformed) is rejected with 400 instead of stored. Covered by an integration test.

### S-18 · Socket failure broke a completed wallet movement — MEDIUM — FIXED
`walletController.deposit/withdraw/transfer` saved the balance and then called `getIO()` unguarded. When Socket.IO was not initialised the request returned `500` *after* the money had moved, inviting a retry that debits or credits twice.
**Fix:** emissions go through a `safeEmit` helper; a notification failure is logged and never fails or rolls back the wallet operation.

### S-19 · Mass assignment on team/location/supplier/purchase-order updates — LOW — FIXED
Update handlers passed `req.body` straight to `findOneAndUpdate`, so a client could set `businessId`, `userId` (or `orderNumber`/approval fields on a purchase order) on an existing document.
**Fix:** tenant, owner and document-number/approval fields are stripped before the update; purchase-order totals are recomputed from items and a client-supplied `totalPrice`/`totalAmount` is ignored.

## 2. Security test coverage added

`server/tests/authorization.test.js`
- tenant filter always uses the server-resolved business id
- a client-supplied `businessId` never becomes the scope
- role middleware denies unauthenticated (401) and disallowed roles (403), allows permitted roles

Verified by HTTP during this session:
- `GET /api/invoices` → 401 without a token
- `GET /api/financial-summary` → 401 without a token
- security headers present on API responses
- `/api/health` reports `degraded`/503 when the database is down

## 3. Open risk register

| ID | Risk | Severity | Owner action |
|---|---|---|---|
| R-01 | Team/locations/services/wallet/purchasing are tenant scoped; **support tickets, messaging and the storefront customer login are not** | Medium | Extend `requireTenant`/tenant resolution to those, then make `(businessId, email)` unique |
| R-02 | M-Pesa callbacks unverified, no reconciliation | High | Implement before enabling payments |
| R-03 | No backups/restore drill | High | Atlas automated backup + quarterly restore test |
| R-04 | JWT cannot be revoked; no refresh rotation | Medium | Add `passwordChangedAt` + short TTL |
| R-05 | No dependency scanning in CI | Medium | `npm audit` gate + Dependabot |
| R-06 | No error tracking / alerting | Medium | Sentry or equivalent |
| R-07 | Upload policy not enforced | Medium | MIME allowlist + signed URLs |
| R-08 | No KRA eTIMS compliance | High (commercial) | Decide scope, integrate before claiming compliance |

## 4. Disclosure policy

Report vulnerabilities to `security@mybiz.com`. Do not test against customer data. No bounty programme exists yet.
