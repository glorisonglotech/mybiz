const UserActivity = require('../models/userActivity');
const geoip = require('geoip-lite');

/**
 * Writes a POS audit entry synchronously. Unlike the general activity logger
 * (queued and batched), money-related POS actions must be durable before the
 * response is returned, so they are written directly. A failed audit write is
 * logged but never masks the business operation that already succeeded.
 */
async function recordPosAudit({
  businessId,
  userId,
  action,
  description,
  entityType = 'pos_sale',
  entityId,
  metadata = {},
  riskLevel = 'low',
  req,
}) {
  try {
    const enriched = {
      businessId,
      userId,
      action,
      category: 'pos',
      description,
      entityType,
      entityId,
      riskLevel,
      metadata: {
        additionalData: metadata,
        success: true,
      },
      timestamp: new Date(),
    };

    if (req) {
      const ip = req.ip || req.headers?.['x-forwarded-for'];
      const geo = ip ? geoip.lookup(String(ip).split(',')[0].trim()) : null;
      enriched.metadata.ipAddress = ip;
      enriched.metadata.userAgent = req.headers?.['user-agent'];
      enriched.metadata.location = geo
        ? { country: geo.country, city: geo.city, coordinates: { lat: geo.ll[0], lng: geo.ll[1] } }
        : null;
    }

    await UserActivity.create(enriched);
  } catch (error) {
    console.error('POS audit write failed:', error.message);
  }
}

module.exports = { recordPosAudit };
