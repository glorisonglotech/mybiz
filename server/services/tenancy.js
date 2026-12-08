const Business = require('../models/business');
const { generateUniqueSubdomain } = require('./subdomains');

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

async function assignSubdomain(business, preferredSubdomain) {
  if (business.subdomain) return business;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    let candidate;
    try {
      candidate = await generateUniqueSubdomain(
        Business,
        business.name,
        attempt === 0 ? preferredSubdomain : undefined
      );
    } catch (error) {
      // A caller-chosen subdomain that is invalid or taken is a user error.
      if (error.status === 400 || error.status === 409) throw error;
      candidate = undefined;
    }
    if (!candidate) continue;

    try {
      const updated = await Business.findOneAndUpdate(
        {
          _id: business._id,
          $or: [{ subdomain: { $exists: false } }, { subdomain: null }, { subdomain: '' }],
        },
        { $set: { subdomain: candidate, slug: business.slug || candidate } },
        { new: true, runValidators: true }
      );
      if (updated) return updated;

      // Another request assigned one first; use it.
      const current = await Business.findById(business._id);
      if (current?.subdomain) return current;
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
  }

  return business;
}

async function ensureBusinessForUser(user, options = {}) {
  if (!user) {
    const error = new Error('Authentication required');
    error.status = 401;
    throw error;
  }

  if (user.businessId) {
    const existing = await Business.findById(user.businessId);
    if (existing) return assignSubdomain(existing, options.preferredSubdomain);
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

  business = await assignSubdomain(business, options.preferredSubdomain);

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

module.exports = { ensureBusinessForUser, tenantFilter, assignSubdomain };
