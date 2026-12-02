# MyBiz — Product Strategy & Execution Roadmap

> Prices, segments and conversion assumptions in this document are **hypotheses to be validated with real customers**. They are not market research results and must not be quoted to investors as validated.

## 1. Who MyBiz is for (launch ICP)

**Primary ICP — Kenyan micro/small retail and distribution businesses, 1–15 staff, KES 150k–3M monthly turnover, Nairobi + secondary towns.**

Why this segment first:

- Highest pain per shilling: they already track stock and sales, usually in a book or Excel, and lose money on stock-outs, unpaid invoices and untracked expenses.
- They can adopt a system without an IT function.
- They pay monthly if the tool visibly recovers money (debt chased, stock protected).
- MyBiz already has inventory + orders + invoices + expenses — the closest fit to what they need today.

**Secondary (month 4+):** service businesses (salons, clinics, consultancies) — they need appointments, invoices, staff and reminders, and those modules already exist in partial form.

**Deliberately not first:** restaurants (POS/hardware/KDS integrations), large distributors (multi-warehouse), enterprises (procurement, SSO). Serving them now would distort the product.

### Personas

| Persona | Role | Job to be done | What makes them pay |
|---|---|---|---|
| **Wanjiku, 38** | Owner, hardware shop, 4 staff | "Know what I sold, what's left, who owes me" | Stock accuracy, invoice + M-Pesa reconciliation, one monthly report |
| **Brian, 27** | Manager, wholesale distributor | "Stop my team from selling below price or losing stock" | Roles/permissions, stock movement history, price control |
| **Amina, 34** | Owner, salon with 3 stylists | "Fill my chairs and get paid on time" | Appointments, reminders, deposit invoices |

### Positioning

> **MyBiz — run the whole business from your phone.** Stock, sales, invoices, M-Pesa payments and expenses in one place, priced for Kenyan SMEs.

Differentiation against incumbents:

- **vs spreadsheets:** connected records (a sale reduces stock and creates revenue), mobile-first, no formula maintenance.
- **vs QuickBooks/Zoho/Odoo:** priced in KES for a Kenyan SME, M-Pesa native, VAT handling preset, no implementation consultant, opinionated (fewer settings to get wrong).
- **vs local POS apps:** business-wide, not till-only — invoices, expenses, profit, staff, not just receipts.

## 2. The five questions

1. **Why choose MyBiz?** One connected system a shop owner can learn in an afternoon, at a price a shop can justify monthly.
2. **Better than spreadsheets how?** Stock and revenue update themselves; no double entry; works on a phone; history is auditable.
3. **Better than global SaaS how?** M-Pesa first, KES/VAT/timezone defaults, SME-shaped workflows, local support, a tenth of the price.
4. **Why Kenya-specific?** Payment reality (M-Pesa is the rail), tax reality (16% VAT, eTIMS direction), device reality (Android, intermittent data), language/format reality.
5. **What earns the monthly fee?** Getting paid faster (invoices + M-Pesa reconciliation + reminders), not running out of stock, and a trustworthy profit number. Those three are the paywall.

## 3. Build priority (impact × confidence ÷ effort)

| Rank | Feature | Value | Effort | Decision |
|---|---|---|---|---|
| 1 | Invoice → payment → ledger correctness | Revenue integrity | Done (this session) | Ship |
| 2 | Tenant isolation everywhere | Trust/sales blocker | Medium | P0 |
| 3 | M-Pesa reconciliation (matches payment to invoice) | Core Kenyan value | High | P0/P1 |
| 4 | Stock movement ledger + low-stock alerts | Retention | Medium | P1 |
| 5 | Customer ledger (who owes what) | Cash collection | Medium | P1 |
| 6 | PDF invoice + WhatsApp/SMS send | Distribution of value | Low/Medium | P1 |
| 7 | Profit & loss + VAT summary report | "Why we pay" | Low | P1 |
| 8 | Onboarding wizard + sample data | Activation | Low | P1 |
| 9 | Plans, limits, M-Pesa billing | Monetisation | Medium | P2 |
| 10 | KRA eTIMS | Compliance | Very high | P2 (partner/decide) |
| 11 | AI assistant grounded in tenant data | Differentiator | Medium | P3 |
| 12 | Customer self-service portal | Growth | High | P3 |

## 4. Pricing (hypothesis)

Kenyan SME benchmarks: POS/accounting tools commonly land between KES 1,000 and KES 8,000/month; global tools run USD 20–60+/month, which is a hard sell for a 4-person shop.

| Plan | KES / month | KES / year (−17%) | Users | Businesses | Included |
|---|---|---|---|---|---|
| **Starter** | 1,500 | 15,000 | 2 | 1 | Invoicing, expenses, products, basic reports |
| **Professional** | 3,500 | 35,000 | 6 | 1 | + orders, inventory alerts, customers, payment reconciliation |
| **Business** | 7,500 | 75,000 | 15 | 2 | + roles/permissions, multi-location, advanced reports, audit log |
| **Enterprise** | from 20,000 | custom | 50+ | 5+ | + SSO, priority support, integrations, SLA |

- **Trial over freemium:** 14 days full access, no card, because freemium in a data-heavy product invites permanent free-riding and support cost.
- **Annual upfront via M-Pesa** (2 months free) is the cash-flow lifeline.
- **Failed payment:** 7-day grace with in-app banner, then read-only (data preserved), then suspension after 30 days. Never delete data for non-payment.
- **Upgrade path:** in-app, prorated; **downgrade** at period end, with over-limit users set to read-only rather than deleted.

## 5. First 100 paying customers

Ranked by realistic yield for a Kenyan SME SaaS:

1. Direct outreach in one geographic cluster (e.g. one Nairobi market/estate) — 200 conversations → ~25 trials → ~10 paying.
2. Referral incentive: one month free for both sides.
3. Partner channel: SACCOs, business associations, accountants, POS hardware resellers.
4. Hands-on onboarding: the founder sets up the first 20 businesses personally.
5. Content: "how to stop stock-outs", "M-Pesa reconciliation template".
6. Testimonials with real numbers (stock value recovered, days-to-payment reduced).

No projection is claimed beyond: 100 paying businesses at ~KES 3,000 blended = ~KES 300k MRR, which is the first milestone that justifies full-time operation.

## 6. Product readiness scorecard (honest)

| Dimension | Score | Reasoning |
|---|---|---|
| Product functionality | 35/100 | Many modules, several incomplete; invoice/finance core only now trustworthy; no POS, no reconciliation |
| UI/UX | 45/100 | Modern stack and component library, but 60+ pages of inconsistent patterns, forced splash, no onboarding, unclear mobile nav |
| Performance | 40/100 | 2.04 MB single JS chunk; no code splitting; DB queries unpaginated in places; no measured load test |
| Security | 45/100 | Critical auth + IDOR fixed, headers/limits added; tenancy partial, no revocation, unverified payment callbacks |
| Architecture | 55/100 | Sound monolith with token boundary; tenancy foundation now real; no jobs, no cache, no migrations runner |
| Scalability | 40/100 | Single instance, no Redis/adapter, report aggregation in-request |
| Data integrity | 50/100 | Invoice/expense/ledger rules now enforced and unit tested; orders and stock movement still unvalidated; no DB transactions |
| Kenya-first readiness | 20/100 | KES/VAT/Nairobi defaults exist; M-Pesa unverified, no eTIMS, no WhatsApp, no offline mode |
| Monetisation | 5/100 | No billing, no plan enforcement, no paywall |
| Customer experience | 20/100 | No onboarding, help centre is static, no lifecycle emails, no feedback loop |
| Operational readiness | 25/100 | Deploy configs exist; no CI, no monitoring, no backups drill, no runbook |

**Total ≈ 34/100.** To reach 90+: finish tenancy, verified M-Pesa + reconciliation, paid plans with enforcement, onboarding + mobile nav, CI with integration tests, monitoring/backups, and an external security review.

## 7. Execution roadmap

### Days 1–30 — Launch critical
| Epic | Task | Acceptance | Effort |
|---|---|---|---|
| Tenancy | Backfill and scope products/orders/customers/appointments | Two accounts never see each other's rows; integration test proves it | M |
| Finance | Order → invoice → payment consistency; refund/void | Paying twice is impossible; refund restores stock and ledger | M |
| Finance | PDF invoice + send by email | Customer receives a correct PDF within 10 s | S |
| Auth | Token revocation + 30-day sessions | Password reset kills old tokens | S |
| Ops | CI running unit tests + build; Sentry; Atlas backups | Red pipeline blocks merge; restore tested once | M |
| UX | Remove splash gate; onboarding wizard; mobile nav | New user creates first invoice in < 5 min on a phone | M |

### Days 31–60 — Revenue critical
| Epic | Task | Acceptance | Effort |
|---|---|---|---|
| Payments | M-Pesa STK + C2B with verified callbacks and reconciliation | A real KES 1 payment marks the right invoice paid exactly once | L |
| Reporting | P&L, VAT summary, aged receivables | Numbers reconcile to ledger to the cent | M |
| Customers | Customer ledger + statement + reminders | Statement matches invoices | M |
| Billing | Plans, limits, M-Pesa subscription collection, grace periods | Downgrade enforces limits without data loss | L |
| Inventory | Stock movement ledger + low-stock alerts | Every sale/adjustment produces a movement row | M |

### Days 61–90 — Growth
| Epic | Task | Acceptance | Effort |
|---|---|---|---|
| Compliance | Decide eTIMS scope; partner integration if required | Signed-off compliance statement | XL |
| Growth | Referrals, in-app help, testimonials, analytics funnel | Activation and churn measurable | M |
| AI | Grounded business summary (read-only, labelled generated) | No invented numbers; source rows cited | M |
| Multi-location | Locations + per-location stock | Stock per location reconciles | L |
| Portal | Customer invoice portal + payment link | Customer pays without an account | L |

Complexity: S ≤ 1 day, M ≤ 3 days, L ≤ 1 week, XL > 1 week (one engineer).
Priorities map to: Launch critical = P0, Revenue critical = P1, Growth = P2, Future = P3.
