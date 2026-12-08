const crypto = require('crypto');

/**
 * Tenant subdomain generation and host resolution.
 *
 * Every business gets a unique, human readable subdomain such as
 * `acme.mybiz.com`. Generation is deterministic from the business name, with
 * reserved names blocked and a random suffix as the collision fallback. The
 * unique index on Business.subdomain is the final authority, so two requests
 * racing for the same name cannot both win.
 */

const RESERVED_SUBDOMAINS = new Set([
  'admin', 'api', 'app', 'support', 'mail', 'www', 'dashboard', 'docs',
  'status', 'help', 'billing', 'cdn', 'static', 'assets', 'smtp', 'imap',
  'pop', 'ftp', 'ns1', 'ns2', 'ns3', 'dev', 'staging', 'test', 'demo',
  'pos', 'store', 'shop', 'mybiz', 'internal', 'system', 'root', 'login',
  'signup', 'auth', 'account', 'accounts', 'pay', 'payments', 'webhook',
]);

const MAX_SUBDOMAIN_LENGTH = 48;

function slugify(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, MAX_SUBDOMAIN_LENGTH)
    .replace(/-+$/g, '');
}

function isReserved(value) {
  return RESERVED_SUBDOMAINS.has(String(value || '').toLowerCase());
}

/** Returns an error message, or null when the value is a valid subdomain. */
function validateSubdomain(value) {
  const slug = String(value || '').trim().toLowerCase();
  if (!slug) return 'A subdomain is required';
  if (slug.length < 2) return 'Subdomains must be at least 2 characters';
  if (slug.length > MAX_SUBDOMAIN_LENGTH) {
    return `Subdomains cannot be longer than ${MAX_SUBDOMAIN_LENGTH} characters`;
  }
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(slug)) {
    return 'Subdomains may only contain lowercase letters, numbers and hyphens';
  }
  if (slug.includes('--')) return 'Subdomains cannot contain consecutive hyphens';
  if (isReserved(slug)) return `"${slug}" is reserved. Choose another subdomain`;
  return null;
}

/**
 * Builds a candidate list: the clean slug, then numbered variants, then a
 * short random suffix. Bounded so registration can never loop forever.
 */
function candidateSubdomains(name) {
  const base = slugify(name) || 'business';
  const candidates = [];

  if (base.length >= 2 && !isReserved(base)) candidates.push(base);

  for (let i = 2; i <= 20; i += 1) {
    const suffix = `-${i}`;
    const trimmed = base.slice(0, MAX_SUBDOMAIN_LENGTH - suffix.length).replace(/-+$/g, '');
    const candidate = `${trimmed}${suffix}`;
    if (trimmed.length >= 2 && !isReserved(candidate)) candidates.push(candidate);
  }

  for (let i = 0; i < 8; i += 1) {
    const suffix = `-${crypto.randomBytes(3).toString('hex')}`;
    const trimmed = base.slice(0, MAX_SUBDOMAIN_LENGTH - suffix.length).replace(/-+$/g, '');
    const candidate = `${trimmed.length >= 2 ? trimmed : 'biz'}${suffix}`;
    if (!isReserved(candidate)) candidates.push(candidate);
  }

  return candidates;
}

/**
 * Assigns a unique subdomain to a business. Returns the saved subdomain.
 * The caller may pass a preferred subdomain (validated) for explicit choice.
 */
async function generateUniqueSubdomain(Business, name, preferred) {
  if (preferred) {
    const problem = validateSubdomain(preferred);
    if (problem) {
      const error = new Error(problem);
      error.status = 400;
      error.code = 'INVALID_SUBDOMAIN';
      throw error;
    }
    const taken = await Business.exists({ subdomain: String(preferred).toLowerCase() });
    if (taken) {
      const error = new Error('That subdomain is already taken');
      error.status = 409;
      error.code = 'SUBDOMAIN_TAKEN';
      throw error;
    }
    return String(preferred).toLowerCase();
  }

  const candidates = candidateSubdomains(name);
  for (const candidate of candidates) {
    const taken = await Business.exists({ subdomain: candidate });
    if (!taken) return candidate;
  }

  // Extremely unlikely: fall back to a fully random, guaranteed-shape name.
  return `biz-${crypto.randomBytes(6).toString('hex')}`;
}

/**
 * Resolves the tenant subdomain from a Host header. Returns null for the
 * platform root, IP addresses and hosts outside the configured root domain.
 */
function tenantFromHost(host, rootDomain) {
  const cleanHost = String(host || '').split(':')[0].toLowerCase().trim();
  if (!cleanHost) return null;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(cleanHost)) return null;

  const root = String(rootDomain || 'mybiz.com').toLowerCase().trim();
  const roots = [root, `www.${root}`];

  for (const candidate of roots) {
    if (cleanHost === candidate) return null;
    if (cleanHost.endsWith(`.${candidate}`)) {
      const label = cleanHost.slice(0, -(candidate.length + 1));
      // Support a single tenant label only; deeper names are custom domains.
      if (!label || label.includes('.')) return null;
      if (isReserved(label)) return null;
      return { subdomain: label, custom: false };
    }
  }

  // Local development: acme.localhost
  if (cleanHost.endsWith('.localhost')) {
    const label = cleanHost.slice(0, -'.localhost'.length);
    if (label && !label.includes('.') && !isReserved(label)) {
      return { subdomain: label, custom: false };
    }
  }

  return null;
}

/** Public URL for a tenant subdomain. */
function tenantUrl(subdomain) {
  if (!subdomain) return null;
  const root = (process.env.PLATFORM_ROOT_DOMAIN || 'mybiz.com').replace(/^\/+|\/+$/g, '');
  const protocol = process.env.PLATFORM_PROTOCOL || 'https';
  return `${protocol}://${subdomain}.${root}`;
}

module.exports = {
  RESERVED_SUBDOMAINS,
  tenantUrl,
  slugify,
  isReserved,
  validateSubdomain,
  candidateSubdomains,
  generateUniqueSubdomain,
  tenantFromHost,
};
