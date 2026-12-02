const { ensureBusinessForUser } = require('../services/tenancy');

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
