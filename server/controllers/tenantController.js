const Business = require('../models/business');
const {
  validateSubdomain,
  candidateSubdomains,
  tenantUrl,
} = require('../services/subdomains');

const publicBusiness = (business) => ({
  id: business._id,
  name: business.name,
  subdomain: business.subdomain,
  url: tenantUrl(business.subdomain),
  currency: business.currency,
  timezone: business.timezone,
  locale: business.locale,
  taxRate: business.taxRate,
  taxLabel: business.taxLabel,
  logoUrl: business.logoUrl,
  country: business.country,
  status: business.status,
});

/** Resolves the business addressed by the current host. */
exports.getContext = async (req, res) => {
  try {
    if (!req.tenant) {
      return res.status(404).json({ message: 'No business is configured for this address' });
    }
    res.set('Cache-Control', 'public, max-age=60');
    res.json({ business: publicBusiness(req.tenant) });
  } catch (error) {
    res.status(500).json({ message: 'Could not resolve business' });
  }
};

/** Public availability check used by the signup form. */
exports.checkSubdomain = async (req, res) => {
  try {
    const value = String(req.query.value || '').trim().toLowerCase();
    const problem = validateSubdomain(value);
    if (problem) return res.status(400).json({ available: false, message: problem });

    const taken = await Business.exists({ subdomain: value });
    if (!taken) return res.json({ available: true, subdomain: value, url: tenantUrl(value) });

    const suggestions = [];
    for (const candidate of candidateSubdomains(value)) {
      if (suggestions.length >= 3) break;
      // eslint-disable-next-line no-await-in-loop
      const used = await Business.exists({ subdomain: candidate });
      if (!used) suggestions.push(candidate);
    }

    res.json({
      available: false,
      message: 'That subdomain is already taken',
      suggestions,
    });
  } catch (error) {
    res.status(500).json({ message: 'Could not check that subdomain' });
  }
};

/** Lists the addresses this business answers on (for admins). */
exports.getAddresses = async (req, res) => {
  try {
    if (!req.business) return res.status(404).json({ message: 'Business not found' });
    res.json({
      subdomain: req.business.subdomain,
      url: tenantUrl(req.business.subdomain),
      customDomains: req.business.customDomains || [],
      rootDomain: process.env.PLATFORM_ROOT_DOMAIN || 'mybiz.com',
    });
  } catch (error) {
    res.status(500).json({ message: 'Could not load addresses' });
  }
};
