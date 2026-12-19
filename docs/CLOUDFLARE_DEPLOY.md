# Deploying MyBiz on Cloudflare

MyBiz is a MERN stack (React + Vite SPA, Express + Socket.IO API, MongoDB).
Cloudflare hosts the **frontend and edge network**; the **API stays on a Node
host** because Workers cannot run Express/Mongoose/Socket.IO.

```
Browser ──► Cloudflare (DNS + CDN + WAF)
              ├── mybiz.com / www / *.mybiz.com  → Workers Static Assets (client/dist)
              └── api.mybiz.com                  → CNAME → Render/Railway (Express + Socket.IO)
MongoDB Atlas ◄── backend only
```

## 0. No domain yet? Deploy on `*.workers.dev` first

If you don't have a domain, skip sections 1–2's custom-domain parts:

```bash
cd client
npm ci
VITE_API_URL=https://<your-render-app>.onrender.com \
VITE_SOCKET_URL=https://<your-render-app>.onrender.com \
npm run build
npx wrangler login
npx wrangler deploy
```

The SPA is then live at `https://mybiz-client.<account>.workers.dev`.
`client/wrangler.toml` already has the custom-domain routes commented out.

**Limitation:** tenant subdomain storefronts (`{store}.<domain>`) require a
custom domain on a Cloudflare zone — until then storefronts are reachable via
`/client/store/:inviteCode` paths only. When you buy a domain, uncomment the
`routes` block in `wrangler.toml`, set `PLATFORM_ROOT_DOMAIN`, and redeploy.

## 1. Cloudflare zone

1. Add `mybiz.com` to Cloudflare (free plan is enough). Nameservers point to Cloudflare.
2. SSL/TLS mode: **Full (strict)** once the backend has a valid cert (Render/Railway provide one).

## 2. Frontend → Cloudflare Workers Static Assets

`client/wrangler.toml` is already configured: it serves `client/dist` with SPA
fallback and claims `mybiz.com`, `www.mybiz.com` and `*.mybiz.com` (tenant
storefronts resolve by Host header — no per-tenant deploys needed).

```bash
cd client
npm ci
npm run build
npx wrangler login        # one-time, opens browser
npx wrangler deploy
```

`client/public/_headers` is copied into `dist` and applies security headers +
immutable caching for hashed assets.

> Workers Builds (CI) can replace manual deploys later: connect the repo in the
> Cloudflare dashboard, set build command `cd client && npm ci && npm run build`
> and deploy command `npx wrangler deploy`.

## 3. Backend → Render (or Railway/Fly.io)

The repo already has `render.yaml`. The API cannot run on Workers — keep it on
Render and front it with Cloudflare DNS.

1. Deploy the `server/` service (existing `render.yaml` works: `node server.js`).
2. In Cloudflare DNS, create `api.mybiz.com` → CNAME to your Render host,
   **proxied** (orange cloud). WebSockets/Socket.IO work through the proxy.
3. Alternatively use **Cloudflare Tunnel** (`cloudflared`) if you self-host on a VPS.

### Required backend env vars

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `MONGODB_URI` / `MONGO_URI` | MongoDB Atlas connection string |
| `JWT_SECRET` | long random secret |
| `CLIENT_URL` | `https://mybiz.com` |
| `FRONTEND_URL` | `https://mybiz.com` |
| `PLATFORM_ROOT_DOMAIN` | `mybiz.com` |
| `ALLOWED_ORIGINS` *(if used)* | `https://mybiz.com,https://www.mybiz.com` |

CORS already allows `*.mybiz.com` subdomains and the configured client URLs —
verify `server/app.js` `allowedOrigins` includes your production domain.

### MongoDB Atlas

- Create a free M0 cluster, database user, and allow Render's outbound IPs
  (or `0.0.0.0/0` for managed hosts — acceptable for MVP, tighten later).

## 4. Frontend build env vars

Set at build time (Workers Builds env or `.env.production`):

| Variable | Value |
|---|---|
| `VITE_API_URL` | `https://api.mybiz.com` |
| `VITE_SOCKET_URL` | `https://api.mybiz.com` |

Rebuild after changing these — they are baked into the bundle.

## 5. Post-deploy checklist

- [ ] `https://mybiz.com` loads the SPA; `https://api.mybiz.com/api/health` returns `ok`
- [ ] Register a tenant → confirm `{subdomain}.mybiz.com` serves its storefront
  (wildcard route + `PLATFORM_ROOT_DOMAIN=mybiz.com` must match)
- [ ] Socket.IO connects on tenant subdomains (check browser console / Network → WS)
- [ ] M-Pesa callback URL points at `https://api.mybiz.com/api/mpesa/callback`
- [ ] Create the first platform admin:
      `PLATFORM_ADMIN=true PLATFORM_ADMIN_EMAIL=you@mybiz.com PLATFORM_ADMIN_PASSWORD='…' npm run create-admin`
      then log in at `https://mybiz.com/platform-admin/login`
- [ ] Cloudflare → SSL/TLS → Edge Certificates: enable **Always Use HTTPS**

## 6. What does NOT move to Cloudflare

- Express API, Socket.IO, Mongoose → Node host (Render/Railway/Fly/VPS)
- MongoDB → Atlas (or any managed Mongo)
- File uploads (`/uploads`) → stored on the Node host's disk; for production
  move to R2/S3 later (uploads are currently ephemeral on Render's filesystem).
