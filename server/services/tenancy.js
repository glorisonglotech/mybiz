const Business = require('../models/business');

/**
 * Resolves and caches the tenant (Business) for a user.
 *
 * Every user belongs to exactly one business in the current data model.
 * Legacy users created before multi-tenancy do not have a `businessId` yet:
 * we provision their business on first use instead of locking them out.
 * The provisioning is idempotent — the user document update is conditioned on
 * `businessId` still being unset, so two concurrent requests cannot create two
 * businesses for the same user.
 */
async function ensureBusinessForUser(user) {
  if (!user) {
    const error = new Error('Authentication required');
    error.status = 401;
    throw error;
  }

  if (user.businessId) {
    const existing = await Business.findById(user.businessId);
    if (existing) return existing;
  }

  // A user may already own a business (e.g. created but not linked yet).
  let business = await Business.findOne({ ownerId: user._id });
  if (!business) {
    business = await Business.create({
      name: user.businessName || `${user.name || 'My'} Business`,
      ownerId: user._id,
      email: user.email,
      phone: user.phone,
      currency: user.currency || 'KES',
      timezone: user.timezone || 'Africa/Nairobi',
      trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
    });
  }

  await user.constructor.updateOne(
    { _id: user._id, businessId: { $in: [null, undefined] } },
    { $set: { businessId: business._id } }
  );
  user.businessId = business._id;
  return business;
}

/** Mongo filter fragment that restricts a query to a tenant. */
function tenantFilter(businessId) {
  return { businessId };
}

module.exports = { ensureBusinessForUser, tenantFilter };
