# MyBiz — Release Acceptance Checklist

Status as of 2026-12-01 (after session 2). **MyBiz is NOT production ready.** Nothing below is checked unless it was verified in this repository.

Legend: ✅ verified · 🟡 partial · ❌ not met

| # | Criterion | Status | Evidence / gap |
|---|---|---|---|
| 1 | Core customer workflows function | 🟡 | Register → tenant → invoice → payment → ledger → summary is covered by DB-backed integration tests. Order/stock flow and the UI journey are not. |
| 2 | Authentication and authorization work | 🟡 | Signup/login/reset hardened and integration tested; no token revocation or refresh rotation. |
| 3 | Tenant isolation tested | ✅ | 10 integration tests against real MongoDB, including a second business receiving 404/empty list/0 revenue for another tenant's invoices and isolated product lists. |
| 4 | Financial calculations accurate | 🟡 | 13 unit + integration assertions cover totals, VAT, rounding, overpayment, replay, immutability. Order totals still unvalidated (`Mixed` items). |
| 5 | Database persistence reliable | 🟡 | Proven against a real MongoDB in tests. Production backups, restore drill and multi-document transactions still missing. |
| 6 | API endpoints secured | 🟡 | auth, invoices, expenses, financials, products, inventory, orders, appointments are tenant scoped. Team/locations/services/wallet/purchasing/support/messaging still `userId` based. |
| 7 | Critical vulnerabilities resolved | 🟡 | Escalation, IDORs, headers, enumeration fixed and regression tested. M-Pesa callbacks unverified; storefront customer email globally unique. |
| 8 | Production builds succeed | ✅ | `client` Vite build succeeded; server boots with `NODE_ENV=production`. |
| 9 | Critical tests pass | ✅ | `npm test` → 28/28 (18 unit + 10 integration). Coverage remains narrow outside finance/tenancy. |
| 10 | Mobile interfaces usable | ❌ | Not assessed; dashboard lacks a dedicated mobile navigation pattern. |
| 11 | Error handling implemented | 🟡 | Controllers return JSON errors; global handler sanitised. No retry/queue for external calls. |
| 12 | Deployment configuration documented | 🟡 | `render.yaml`, `netlify.toml`, `docs/*` exist; env vars documented; CORS origins must be set exactly. |
| 13 | Backups and recovery considered | ❌ | Not implemented. Required: Atlas automated backups + documented restore drill. |
| 14 | No critical workflow depends on fake data | 🟡 | No mock payment results in production paths, but dashboard placeholder content and `test-*.js` scripts remain. |
| 15 | Customers can start without help | ❌ | No onboarding wizard, no setup checklist, no in-app guidance. |

## Blocking issues before the first paying customer

1. Run the tenancy migration against a copy of production data (`npm run migrate:tenancy -- --dry-run` first).
2. Migrate legacy invoice `paymentStatus` values (`Paid/Unpaid/Pending`) to `unpaid/partial/paid/void`.
3. Scope products/orders/customers/appointments to `businessId`; fix global unique indexes.
4. Execute the customer journey on a real database: register → business → customer → product → sale → invoice → payment → report.
5. Add CI (tests + build) and error tracking; verify Atlas backups with one restore.
6. Do not enable M-Pesa in production until callbacks are verified and reconciled.
7. Add onboarding + mobile navigation.

## Sign-off

| Area | Owner | Signed |
|---|---|---|
| Engineering | — | ✗ |
| Security review (external) | — | ✗ |
| Finance/accounting correctness | — | ✗ |
| Compliance (KRA/eTIMS decision) | — | ✗ |
| Operations (backup + rollback drill) | — | ✗ |

## Rollback plan (documented, untested)

1. Backend: Render keeps previous deploys — redeploy the last known-good commit; verify `/api/health` returns 200.
2. Database: schema changes in this release are additive (new optional fields/collections). Old code keeps working with `businessId` fields present.
3. Frontend: Netlify deploy history → "Publish deploy" on the previous build.
4. If a bad data migration is discovered: stop writes, restore the Atlas snapshot taken immediately before, then replay.
