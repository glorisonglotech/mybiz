# MyBiz

**All-in-one business management platform** — inventory, point of sale, e-commerce storefronts, appointments, team management, and real-time customer messaging in a single multi-tenant application.

![License: ISC](https://img.shields.io/badge/license-ISC-blue.svg)
![Node](https://img.shields.io/badge/node-%E2%89%A522-339933.svg)
![React](https://img.shields.io/badge/react-19-61dafb.svg)

---

## Table of Contents

- [Features](#features)
- [Architecture](#architecture)
- [Tech Stack](#tech-stack)
- [Getting Started](#getting-started)
- [Configuration](#configuration)
- [Scripts](#scripts)
- [Testing & Verification](#testing--verification)
- [Tenant Storefronts](#tenant-storefronts)
- [Project Structure](#project-structure)
- [Deployment](#deployment)
- [Security](#security)
- [Contributing](#contributing)
- [License](#license)

---

## Features

### Business Operations

| Module | Description |
|---|---|
| **Dashboard** | Real-time KPIs, analytics, and business insights |
| **Inventory** | Stock management, variations, low-stock alerts |
| **Point of Sale** | Full POS terminal — offline queue, idempotent checkout, M-Pesa/card/cash, thermal receipts, register sessions |
| **Orders** | Order lifecycle, server-authoritative pricing, payment status, stock deduction |
| **Team** | Staff management with role-based permissions (super_admin, admin, manager, staff, client) |
| **Locations** | Multi-branch support with per-location stock |
| **Finance** | Invoicing, ledger, subscriptions, wallet |
| **Services & Appointments** | Service catalogue, booking flow, availability |

### Customer-Facing

- **Tenant storefronts** — every business gets a subdomain (`{store}.mybiz.com` in production, `{store}.localhost:{port}` in development)
- **Storefront chat** — real-time messaging between customers and the business, with persisted notifications
- **Guest & registered checkout** — M-Pesa, PayPal, cash on delivery
- **PWA** — installable, offline-capable storefront and dashboard

### Platform

- **Multi-tenancy** — subdomain resolution, tenant-scoped data, suspended-tenant enforcement
- **Real-time** — Socket.IO for orders, messages, notifications, typing indicators, live sessions
- **Audit logging** — activity trail for sensitive actions
- **Role-based access control** — fine-grained POS and dashboard permissions

---

## Architecture

```
┌─────────────────────────────────────────────────────┐
│  Client (React 19 + Vite + Tailwind + PWA)          │
│  ├── Dashboard SPA  (/dashboard/*)                  │
│  ├── Tenant storefront ({store}.localhost / .com)   │
│  └── Marketing site (/, /features, /pricing, ...)   │
└──────────────────────┬──────────────────────────────┘
                       │ REST + Socket.IO
┌──────────────────────▼──────────────────────────────┐
│  Server (Node.js + Express + Socket.IO)             │
│  ├── REST API (/api/*)                              │
│  ├── Socket.IO (auth, rooms, messaging, POS events) │
│  ├── Tenant middleware (subdomain → business)       │
│  └── Services (pricing, tenancy, notifications, …)  │
└──────────────────────┬──────────────────────────────┘
                       │
              ┌────────▼────────┐
              │  MongoDB        │
              │  (Mongoose ODM) │
              └─────────────────┘
```

The Express app is created by `server/app.js` (`createApp()`) without binding a port, so tests and the verification suite can exercise the real middleware chain in-process.

---

## Tech Stack

### Frontend (`client/`)

- **React 19** + **Vite** — UI and build tooling
- **Tailwind CSS 4** + **Radix UI** — design system
- **React Router** — navigation
- **Socket.IO Client** — real-time updates
- **Axios** — HTTP client with auth interceptors
- **Recharts** — data visualization
- **vite-plugin-pwa / Workbox** — PWA and offline caching

### Backend (`server/`)

- **Node.js** + **Express** — API server
- **MongoDB** + **Mongoose** — persistence
- **Socket.IO** — WebSocket server with JWT auth (users and customers)
- **JWT + bcrypt** — authentication
- **Multer** — file uploads
- **Winston** — logging

### Payments

- **M-Pesa** (Daraja) — STK push, C2B
- **PayPal** — orders API
- **Cash / card / bank transfer** — manual POS and checkout methods

---

## Getting Started

### Prerequisites

- Node.js 22+
- MongoDB (local instance or Atlas)
- npm

### 1. Clone and install

```bash
git clone https://github.com/glorisonglotech/mybiz.git
cd omnibiz

# Install both workspaces
cd server && npm install && cd ..
cd client && npm install && cd ..
```

### 2. Configure environment

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
```

Edit `server/.env` with at minimum:

```env
NODE_ENV=development
PORT=5000
MONGO_URI=mongodb://localhost:27017/omnibiz
JWT_SECRET=change-me-to-a-long-random-string
CLIENT_URL=http://localhost:5173
```

And `client/.env`:

```env
VITE_API_URL=http://localhost:5000
```

### 3. Run

```bash
# From the repo root — starts API (:5000) and client (:5173) together
npm run dev
```

Or individually:

```bash
npm run server   # API only  → http://localhost:5000
npm run client   # Web only  → http://localhost:5173
```

### 4. Create the first admin

```bash
cd server
npm run create-admin
```

---

## Configuration

### Backend environment (`server/.env`)

| Variable | Purpose |
|---|---|
| `NODE_ENV` | `development` / `production` / `test` |
| `PORT` | API port (default `5000`) |
| `MONGO_URI` / `MONGODB_URI` | MongoDB connection string |
| `JWT_SECRET` | Token signing secret (**required**) |
| `CLIENT_URL` / `FRONTEND_URL` | Allowed CORS origins |
| `EMAIL_*` | SMTP credentials for transactional email |
| `MPESA_*` | Daraja consumer key/secret, shortcode, passkey, environment |
| `PAYPAL_*` | PayPal client id/secret, mode |
| `CLOUDINARY_*` | Optional image hosting |
| `GEMINI_API_KEY` / `DEEPSEEK_API_KEY` | Optional AI insights |

### Frontend environment (`client/.env`)

| Variable | Purpose |
|---|---|
| `VITE_API_URL` | Backend base URL (no trailing `/api`) |
| `VITE_GOOGLE_CLIENT_ID` | Optional OAuth |

> Never commit `.env` files. Only the `.env.example` templates are tracked.

---

## Scripts

### Root

| Command | Description |
|---|---|
| `npm run dev` | Start API + client concurrently |
| `npm run server` | Start API only (nodemon) |
| `npm run client` | Start Vite dev server only |
| `npm run build` | Install server deps + production client build |
| `npm start` | Run the API in production mode |
| `npm run electron` | Run the app as a desktop shell |

### Server (`server/`)

| Command | Description |
|---|---|
| `npm run dev` | API with hot reload |
| `npm start` | Production API |
| `npm test` | Unit/integration tests (`node --test`) |
| `npm run verify` | End-to-end API verification suite |
| `npm run create-admin` | Interactive super-admin creation |
| `npm run make-admin` | Promote a user to admin |
| `npm run migrate:tenancy` | Backfill tenant subdomains for existing businesses |
| `npm run seed` | Seed demo data |

### Client (`client/`)

| Command | Description |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run build` | Production build (PWA) |
| `npm run preview` | Preview the production build |

---

## Testing & Verification

```bash
cd server
npm test          # unit/integration tests
npm run verify    # end-to-end suite (real app + in-memory MongoDB + Socket.IO)
```

The verification suite boots the actual Express app on an ephemeral port, exercises auth, tenancy, RBAC, orders, stock deduction, invoicing, audit logs, and Socket.IO delivery, then exits non-zero on any failure.

---

## Tenant Storefronts

Every business can claim a subdomain at signup. Storefront URLs are generated client-side so they are correct in every environment:

| Environment | Storefront URL |
|---|---|
| Development | `http://{store}.localhost:5173` |
| Production | `https://{store}.mybiz.com` |

- `client/src/lib/tenant.js` — host detection and URL building
- `server/services/subdomains.js` — uniqueness, reserved names, host resolution
- `server/middlewares/tenantMiddleware.js` — attaches tenant context, blocks cross-tenant access
- `GET /api/public/tenant/:host` — resolves a storefront host to its business

CORS and Socket.IO both allow `*.localhost`, `*.127.0.0.1`, and `*.mybiz.com` origins automatically.

---

## Project Structure

```
omnibiz/
├── client/                     # React frontend (Vite + PWA)
│   └── src/
│       ├── components/         # UI components (dashboard, pos, storefront, ui)
│       ├── pages/              # Route pages (dashboard/*, client/*, marketing)
│       ├── context/            # Auth, customer auth, cart, socket, theme, PWA
│       ├── lib/                # api client, tenant helpers, POS offline queue
│       └── services/           # Update/PWA services
├── server/                     # Express + Socket.IO backend
│   ├── controllers/            # Route handlers
│   ├── models/                 # Mongoose schemas
│   ├── routes/                 # REST route definitions
│   ├── middlewares/            # Auth, tenant, RBAC, validation
│   ├── services/               # Business logic (pricing, tenancy, notifications, …)
│   ├── config/                 # Socket.IO, DB, logger
│   ├── scripts/                # Admin, seed, migration, verify utilities
│   └── tests/                  # node:test suites
├── docs/                       # Deployment and design documentation
├── IMPLEMENTATION_PROGRESS.md  # Session-by-session implementation log
└── package.json                # Workspace root scripts
```

---

## Deployment

### Frontend

- **Netlify** — build `cd client && npm install && npm run build`, publish `client/dist` (see `docs/NETLIFY_DEPLOY.md`)
- **GitHub Pages** — `npm run build:gh-pages && npm run deploy`

### Backend

- **Render** — build `cd server && npm install`, start `node server.js`
- Any Node.js host works; set the environment variables above and ensure `CLIENT_URL`/`FRONTEND_URL` point at the deployed frontend.

### Production checklist

- [ ] `NODE_ENV=production`
- [ ] Strong `JWT_SECRET`
- [ ] MongoDB Atlas (or managed) connection string
- [ ] `CLIENT_URL` / `FRONTEND_URL` set to the production origin
- [ ] Payment provider credentials (M-Pesa/PayPal) in sandbox or live mode
- [ ] Wildcard DNS for `{store}.mybiz.com` → frontend host

---

## Security

- JWT authentication for users and customers (separate token types)
- bcrypt password hashing
- Helmet security headers, CORS allow-list with tenant subdomain support
- Rate limiting on API endpoints
- Tenant isolation enforced server-side (no cross-tenant reads)
- Idempotency keys on POS checkout to prevent double-charging
- Audit logging for sensitive operations
- Environment variables never committed; `.env.example` files document required keys

---

## Contributing

1. Fork the repository and create a feature branch
2. Keep changes focused; follow the existing code style
3. Add or update tests for new behaviour
4. Run `npm test` and `npm run verify` in `server/`, and `npm run build` in `client/`
5. Open a pull request with a clear description

---

## License

ISC — see [LICENSE](LICENSE).

---

## Support

- Implementation log: [IMPLEMENTATION_PROGRESS.md](IMPLEMENTATION_PROGRESS.md)
- Deployment guides: [`docs/`](docs/)
