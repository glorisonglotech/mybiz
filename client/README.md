# MyBiz — Client

React 19 single-page application for the MyBiz platform: the business dashboard, tenant storefronts, and marketing site. Built with Vite, Tailwind CSS, Radix UI, Socket.IO, and shipped as an installable PWA.

For full project documentation, see the [root README](../README.md).

## Quick start

```bash
npm install
cp .env.example .env   # set VITE_API_URL=http://localhost:5000
npm run dev            # http://localhost:5173
```

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Vite dev server (HMR) |
| `npm run build` | Production build with PWA/service worker |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | ESLint |

## Structure

```
src/
├── components/   # UI components (dashboard, pos, storefront, ui primitives)
├── pages/        # Route pages — dashboard/*, client/*, marketing
├── context/      # Auth, customer auth, cart, socket, theme, PWA providers
├── lib/          # api client, tenant helpers, POS offline queue
└── services/     # Update and PWA services
```

## Notes

- Tenant storefronts are served from subdomains (`{store}.localhost:5173` in dev, `{store}.mybiz.com` in production). Host detection lives in `src/lib/tenant.js`.
- The PWA manifest is defined once in `vite.config.js` and served by a dev middleware; `public/` is gitignored, so there is no static manifest file.
- API calls go through `src/lib/api.js`, which attaches the correct token (user vs customer) and only redirects to `/loginpage` from dashboard routes.
