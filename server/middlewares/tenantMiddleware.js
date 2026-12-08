const { ensureBusinessForUser } = require('../services/tenancy');
const { getUserPermissions } = require('./roleMiddleware');
const Business = require('../models/business');
const { tenantFromHost } = require('../services/subdomains');

/**
 * Resolves a tenant from the request host (acme.mybiz.com or a future custom
 * domain) and attaches it to `req.tenant`. A request on the platform root or
 * an IP simply continues without a tenant; authenticated requests are still
 * resolved from the user and cross-checked in requireTenant.
 */
exports.resolveSubdomainTenant = async (req, res, next) => {
  try {
    const host = req.hostname || req.get('host') || '';
    const rootDomain = process.env.PLATFORM_ROOT_DOMAIN || 'mybiz.com';
    const parsed = tenantFromHost(host, rootDomain);

    req.tenant = null;
    req.tenantSubdomain = null;

    if (parsed?.subdomain) {
      const business = await Business.findOne({ subdomain: parsed.subdomain });
      if (business) {
        req.tenant = business;
        req.tenantSubdomain = business.subdomain;
      }
      return next();
    }

    // Custom domains: look the exact host up in the tenant's domain list.
    const cleanHost = String(host).split(':')[0].toLowerCase();
    if (cleanHost && !cleanHost.endsWith(`.${rootDomain}`) && !cleanHost.endsWith('.localhost')) {
      const business = await Business.findOne({ customDomains: cleanHost });
      if (business) {
        req.tenant = business;
        req.tenantSubdomain = business.subdomain;
      }
    }
    next();
  } catch (error) {
    console.error('Tenant resolution error:', error.message);
    next();
  }
};

/**
 * Attaches `req.business`, `req.businessId` to an authenticated request.
 *
 * Tenant identity ALWAYS comes from the authenticated user (server side).
 * A client supplied business id in the body, query string or headers is
 * ignored, which closes the most common multi-tenant IDOR class.
 */
exports.requireTenant = async (req, res, next) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    const business = await ensureBusinessForUser(req.user);
    if (business.status === 'suspended') {
      return res.status(403).json({
        message: 'This business account is suspended. Contact support to restore access.',
        code: 'TENANT_SUSPENDED',
      });
    }

    // A request addressed to another tenant's subdomain is refused even when
    // the caller holds a valid token for a different business. This closes the
    // hosted-storefront class of cross-tenant access.
    if (req.tenant && String(req.tenant._id) !== String(business._id)) {
      return res.status(403).json({
        message: 'This address belongs to a different business',
        code: 'TENANT_MISMATCH',
      });
    }
    if (req.tenant && req.tenant.status === 'suspended') {
      return res.status(403).json({
        message: 'This business account is suspended',
        code: 'TENANT_SUSPENDED',
      });
    }

    req.business = business;
    req.businessId = business._id;
    next();
  } catch (error) {
    if (error.status === 401) {
      return res.status(401).json({ message: error.message });
    }
    console.error('Tenant middleware error:', error);
    res.status(500).json({ message: 'Could not resolve business account' });
  }
};

/**
 * Ensures the authenticated user holds one of the given business roles.
 * Use after `requireTenant`.
 */
/**
 * POS permission check. Uses the merged role defaults plus the user's stored
 * permission overrides, so accounts created before POS existed still work.
 */
exports.requirePosPermission = (permission) => (req, res, next) => {
  if (!req.user) return res.status(401).json({ message: 'Authentication required' });
  const permissions = getUserPermissions(req.user);
  if (permissions[permission] !== true) {
    return res.status(403).json({
      message: 'You do not have permission to perform this action',
      required: permission,
    });
  }
  next();
};

exports.requireBusinessRole = (roles) => (req, res, next) => {
  const allowed = Array.isArray(roles) ? roles : [roles];
  if (!req.user) return res.status(401).json({ message: 'Authentication required' });
  if (!allowed.includes(req.user.role)) {
    return res.status(403).json({
      message: 'You do not have permission to perform this action',
      required: allowed,
      current: req.user.role,
    });
  }
  next();
};
