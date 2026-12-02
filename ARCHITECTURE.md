# MyBiz — Architecture

## 1. Runtime topology

```
Browser (React 19 SPA)           Electron shell (optional)
        │  HTTPS / JWT                 │
        ▼                              ▼
   Express 5 API  ──────────────  same API
     ├─ MongoDB (Mongoose 8)
     ├─ Socket.IO (realtime)
     ├─ Cloudinary (files)
     ├─ Nodemailer / Twilio
     └─ M-Pesa Daraja, Gemini/DeepSeek
```

Hosting: frontend on Netlify/GitHub Pages, API on Render (`render.yaml`), database on MongoDB Atlas with local fallback (`server/config/db.js`).

## 2. Request pipeline (server)

```
helmet → rate limit → CORS → JSON body (2 MB) → route
  → protect (JWT → User)
  → requireTenant (User → Business, req.businessId)
  → requireBusinessRole / requirePermission
  → controller (validation + business rules)
  → Mongoose model (tenant-scoped query)
```

## 3. Multi-tenancy model

```
Business (tenant root)
   ├─ ownerId → User
   ├─ currency, timezone, taxRate, taxLabel, plan
   └─ invoiceSequence (atomic counter)

User
   └─ businessId → Business   (one business per user today)

businessId-bearing documents:
   Invoice, Expense, Transaction (+ products/orders/customers pending backfill)
```

Rules enforced in code:

1. Tenant identity is **derived from the authenticated user** (`req.user.businessId` via `ensureBusinessForUser`). A `businessId` in the request body, query or header is ignored.
2. Every query includes `businessId`; every write stamps it.
3. Document numbers are generated per tenant with `$inc` on `Business.invoiceSequence`, never `max()+1`.
4. A suspended business receives `403 TENANT_SUSPENDED` from `requireTenant`.

Legacy users without a `businessId` are provisioned lazily and idempotently, so old accounts keep working. `server/scripts/migrateTenancy.js` backfills historical documents (`--dry-run` supported).

**Known gap:** Products, Orders, Customers, Appointments, Team and Wallet still filter by `userId`. Two businesses sharing one staff member would share those rows. This is scheduled in the roadmap (P1).

## 4. Financial data flow

```
Invoice (business, items[])
   totals computed by services/invoiceMath (integer cents, half-up rounding)
   posted by ├─ createInvoice        → status unpaid
             ├─ recordPayment        → validates amount ≤ outstanding
             │                          rejects duplicate reference
             │                          writes Transaction (idempotent)
             └─ markInvoiceAsPaid    → settles balance, same rules

Expense ──► recordLedgerEntry (reference = expense:<id>) ──► Transaction
Delete expense ──► removeLedgerEntriesFor

Transaction ──► /api/financial-summary (aggregation, tenant scoped)
            ──► /api/reports/financial-overview
```

Invariants:

- Money is stored as currency units but **computed in integer cents**.
- `totalAmount = subtotal − discount + tax`; the server never trusts a client total.
- `amountPaid` only changes through `recordPayment`; `balanceDue` is derived.
- Invoices with recorded payments cannot be deleted or downgraded below paid value.
- Ledger writes are idempotent on `(businessId, reference, type)`.

Not yet atomic: invoice write + ledger write are two documents without a MongoDB session. The idempotency key prevents duplicates on retry, but a crash between the two writes can lose one ledger row. A replica-set deployment with `session.withTransaction` is the fix (see roadmap).

## 5. Security architecture

| Control | Implementation |
|---|---|
| Password hashing | bcryptjs cost 12 at signup/reset |
| Session | stateless JWT, 7 days, no refresh/rotation yet |
| Authorization | `protect` + `requireTenant` + role middleware; tenant scope in queries |
| Headers | `helmet` (CSP disabled at API layer) |
| Rate limits | 600 req/15 min per IP globally; 20/15 min on auth |
| Input | per-controller validation; invoice totals recomputed |
| Errors | generic 500 body in production, stack onlcope in queries |
| Headers | `helmet` (CSP disabled at API layer) |
| Rate limits | 600 req/15 min per IP globally; 20/15 min on auth |
| Input | per-controller validation; invoice totals recomputed |
| Errors | generic 500 body in production, stack only in development |
| Secrets | `.env` only, `.env.example` template committed |

## 6. Scaling path (10k businesses / 100k users)

Start simple — one API service, one Mongo replica set, indexes on `businessId`:

1. **Now → 1k businesses**: single Render instance, Atlas M10, add composite indexes `(businessId, createdAt)` on hot lists.
2. **1k → 10k**: horizontal API replicas behind a load balancer, Redis for Socket.IO adapter and rate-limit store, move report generation to a worker (BullMQ).
3. **10k+**: split read-heavy reporting into a separate service reading a replica; move file handling fully to object storage with signed URLs.
4. Only split services with a measured bottleneck. No microservices before that.

## 7. Architectural decisions

- **One business per user, membership table deferred.** Simplest correct model for an SME product; `User.businessId` can later become a `Membership` collection without changing document scoping.
- **Stored totals, not computed on read.** Reports must not depend on current product prices.
- **Idempotent ledger rather than double-entry accounting.** Sufficient for SME bookkeeping; a full chart-of-accounts is a later, separate decision.
- **No ORM abstraction layer.** Mongoose models are the contract; controllers hold business rules.
