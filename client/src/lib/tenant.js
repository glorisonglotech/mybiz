import api from "@/lib/api";

/**
 * Tenant (subdomain) storefront helpers.
 *
 * Mirrors server/services/subdomains.js tenantFromHost: a tenant label exists
 * when the hostname is `<label>.<rootDomain>` or `<label>.localhost` in dev.
 * The platform apex, www and reserved names are not tenants.
 */

export const ROOT_DOMAIN = (import.meta.env.VITE_ROOT_DOMAIN || "mybiz.com").toLowerCase();

const RESERVED = new Set([
  "admin", "api", "app", "support", "mail", "www", "dashboard",
  "pos", "store", "client", "auth", "static", "assets", "cdn",
]);

export function getStorefrontSubdomain() {
  if (typeof window === "undefined") return null;
  const host = window.location.hostname.toLowerCase();
  if (!host) return null;

  const candidates = [ROOT_DOMAIN, `www.${ROOT_DOMAIN}`];
  for (const root of candidates) {
    if (host === root) return null;
    if (host.endsWith(`.${root}`)) {
      const label = host.slice(0, -(root.length + 1));
      if (!label || label.includes(".") || RESERVED.has(label)) return null;
      return label;
    }
  }

  // Local development: acme.localhost
  if (host.endsWith(".localhost")) {
    const label = host.slice(0, -".localhost".length);
    if (label && !label.includes(".") && !RESERVED.has(label)) return label;
  }

  return null;
}

/** True when the SPA is being served on a tenant subdomain. */
export function isTenantHost() {
  return Boolean(getStorefrontSubdomain());
}

/**
 * Resolves the tenant's public storefront context (including the store
 * inviteCode the existing public endpoints expect). Returns null when the
 * host is not a tenant or the store cannot be resolved.
 */
export async function fetchTenantStorefront() {
  const subdomain = getStorefrontSubdomain();
  if (!subdomain) return null;

  const { data } = await api.get("/public/storefront", { params: { subdomain } });
  return data?.store || null;
}

/** Public URL for a tenant subdomain (used for invite links). */
export function tenantStorefrontUrl(subdomain) {
  if (!subdomain) return null;
  const protocol = window.location.protocol;
  const host = window.location.hostname.toLowerCase();
  const port = window.location.port ? `:${window.location.port}` : "";

  // Local development: any loopback host → acme.localhost:<vite port>
  if (host === "localhost" || host.endsWith(".localhost") || host === "127.0.0.1") {
    return `${protocol}//${subdomain}.localhost${port}`;
  }

  return `${protocol}//${subdomain}.${ROOT_DOMAIN}`;
}
