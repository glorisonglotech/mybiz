const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const User = require('../models/user');
const Business = require('../models/business');
const Order = require('../models/order');
const Mpesa = require('../models/mpesaModel');
const PlatformAuditLog = require('../models/platformAuditLog');
const { queryStatus } = require('../services/mpesaDaraja');

const PLANS = ['free', 'trial', 'starter', 'pro', 'professional', 'business', 'enterprise'];
const TENANT_STATUSES = ['active', 'suspended', 'trial', 'closed'];
const IMPERSONATION_TTL = '15m';

const clientIp = (req) =>
  (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || '';

async function audit(req, { action, targetTenantId, reason, metadata }) {
  try {
    await PlatformAuditLog.create({
      actorId: req.platformAdmin?._id,
      actorEmail: req.platformAdmin?.email,
      action,
      targetTenantId: targetTenantId || undefined,
      reason: reason || undefined,
      metadata: metadata || undefined,
      ip: clientIp(req),
    });
  } catch (error) {
    // Auditing must never break the underlying operation, but it is logged.
    console.error('Platform audit write failed:', error.message);
  }
}

// POST /api/platform/auth/login
exports.login = async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const user = await User.findOne({ email }).select('+password');
    // Same generic failure for unknown email, wrong password and wrong role so
    // the endpoint cannot be used to enumerate platform admins.
    const invalid = () => res.status(401).json({ message: 'Invalid credentials' });
    if (!user || user.role !== 'platform_admin' || user.isActive === false) return invalid();

    const match = await bcrypt.compare(password, user.password);
    if (!match) return invalid();

    const token = jwt.sign(
      { id: user._id, scope: 'platform_admin', tenantId: null },
      process.env.JWT_SECRET,
      { expiresIn: '12h' }
    );

    await PlatformAuditLog.create({
      actorId: user._id,
      actorEmail: user.email,
      action: 'platform.login',
      ip: clientIp(req),
    });

    res.json({
      token,
      user: { id: user._id, name: user.name, email: user.email, role: user.role },
    });
  } catch (error) {
    console.error('Platform login error:', error.message);
    res.status(500).json({ message: 'Login failed' });
  }
};

// GET /api/platform/overview
exports.overview = async (req, res) => {
  try {
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const now = new Date();

    const [totalTenants, byStatus, gmvAgg, activeSubs, failedDaraja, recentSignups, recentAudit] =
      await Promise.all([
        Business.countDocuments(),
        Business.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
        Order.aggregate([
          { $match: { status: { $nin: ['Cancelled', 'Draft', 'Rejected', 'Returned'] } } },
          { $group: { _id: null, total: { $sum: '$total' }, count: { $sum: 1 } } },
        ]),
        Business.countDocuments({
          $or: [
            { planStatus: 'active' },
            { subscriptionExpiresAt: { $gt: now } },
            { subscriptionEndsAt: { $gt: now } },
          ],
        }),
        Mpesa.countDocuments({
          createdAt: { $gte: since24h },
          $or: [{ status: 'Failed' }, { resultCode: { $ne: 0, $exists: true } }],
        }),
        Business.find().sort({ createdAt: -1 }).limit(5).select('name subdomain plan status createdAt').lean(),
        PlatformAuditLog.find().sort({ createdAt: -1 }).limit(10).lean(),
      ]);

    const statusMap = {};
    byStatus.forEach((row) => {
      statusMap[row._id || 'unknown'] = row.count;
    });

    res.json({
      totalTenants,
      tenantsByStatus: statusMap,
      activeSubscriptions: activeSubs,
      platformGmv: gmvAgg[0]?.total || 0,
      platformOrderCount: gmvAgg[0]?.count || 0,
      failedDarajaCallbacks24h: failedDaraja,
      recentSignups,
      recentAudit,
    });
  } catch (error) {
    console.error('Platform overview error:', error.message);
    res.status(500).json({ message: 'Failed to load platform overview' });
  }
};

// GET /api/platform/tenants
exports.listTenants = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const search = String(req.query.search || '').trim();
    const status = String(req.query.status || '').trim();
    const plan = String(req.query.plan || '').trim();

    const filter = {};
    if (TENANT_STATUSES.includes(status)) filter.status = status;
    if (PLANS.includes(plan)) filter.plan = plan;

    if (search) {
      const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const ownerIds = await User.find({ email: regex }).distinct('_id');
      filter.$or = [
        { name: regex },
        { subdomain: regex },
        { email: regex },
        ...(ownerIds.length ? [{ ownerId: { $in: ownerIds } }] : []),
      ];
    }

    const [total, businesses] = await Promise.all([
      Business.countDocuments(filter),
      Business.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);

    const ids = businesses.map((b) => b._id);
    const ownerIds = [...new Set(businesses.map((b) => String(b.ownerId)))];

    const [orderStats, staffStats, owners] = await Promise.all([
      Order.aggregate([
        { $match: { businessId: { $in: ids } } },
        {
          $group: {
            _id: '$businessId',
            orderCount: { $sum: 1 },
            gmv: { $sum: '$total' },
            lastActivity: { $max: '$updatedAt' },
          },
        },
      ]),
      User.aggregate([
        { $match: { businessId: { $in: ids }, role: { $in: ['admin', 'manager', 'staff'] } } },
        { $group: { _id: '$businessId', staffCount: { $sum: 1 } } },
      ]),
      User.find({ _id: { $in: ownerIds } }).select('name email').lean(),
    ]);

    const orderMap = Object.fromEntries(orderStats.map((r) => [String(r._id), r]));
    const staffMap = Object.fromEntries(staffStats.map((r) => [String(r._id), r.staffCount]));
    const ownerMap = Object.fromEntries(owners.map((u) => [String(u._id), u]));

    const tenants = businesses.map((b) => {
      const stats = orderMap[String(b._id)] || {};
      const owner = ownerMap[String(b.ownerId)] || null;
      return {
        id: b._id,
        name: b.name,
        subdomain: b.subdomain || null,
        email: b.email || null,
        plan: b.plan,
        planStatus: b.planStatus,
        status: b.status,
        features: b.features || {},
        subscriptionExpiresAt: b.subscriptionExpiresAt || b.subscriptionEndsAt || null,
        trialEndsAt: b.trialEndsAt || null,
        createdAt: b.createdAt,
        owner: owner ? { name: owner.name, email: owner.email } : null,
        orderCount: stats.orderCount || 0,
        gmv: stats.gmv || 0,
        staffCount: staffMap[String(b._id)] || 0,
        lastActivity: stats.lastActivity || b.updatedAt || null,
      };
    });

    res.json({ tenants, total, page, limit, pages: Math.ceil(total / limit) });
  } catch (error) {
    console.error('Platform tenants error:', error.message);
    res.status(500).json({ message: 'Failed to list tenants' });
  }
};

// PATCH /api/platform/tenants/:tenantId/status
exports.updateTenantStatus = async (req, res) => {
  try {
    const { status, reason } = req.body || {};
    if (!TENANT_STATUSES.includes(status)) {
      return res.status(400).json({ message: `status must be one of: ${TENANT_STATUSES.join(', ')}` });
    }
    if (!reason || !String(reason).trim()) {
      return res.status(400).json({ message: 'A reason is required for status changes' });
    }

    const business = await Business.findById(req.params.tenantId);
    if (!business) return res.status(404).json({ message: 'Tenant not found' });

    const previous = business.status;
    business.status = status;
    await business.save();

    await audit(req, {
      action: 'tenant.status_change',
      targetTenantId: business._id,
      reason: String(reason).trim(),
      metadata: { from: previous, to: status },
    });

    res.json({ tenant: { id: business._id, status: business.status } });
  } catch (error) {
    console.error('Platform status update error:', error.message);
    res.status(500).json({ message: 'Failed to update tenant status' });
  }
};

// PATCH /api/platform/tenants/:tenantId/subscription
exports.updateTenantSubscription = async (req, res) => {
  try {
    const { plan, subscriptionExpiresAt, features } = req.body || {};
    const reason = String(req.body?.reason || '').trim();

    const business = await Business.findById(req.params.tenantId);
    if (!business) return res.status(404).json({ message: 'Tenant not found' });

    const changes = {};
    if (plan !== undefined) {
      if (!PLANS.includes(plan)) {
        return res.status(400).json({ message: `plan must be one of: ${PLANS.join(', ')}` });
      }
      changes.plan = plan;
      business.plan = plan;
    }
    if (subscriptionExpiresAt !== undefined) {
      const date = subscriptionExpiresAt ? new Date(subscriptionExpiresAt) : null;
      if (subscriptionExpiresAt && Number.isNaN(date.getTime())) {
        return res.status(400).json({ message: 'subscriptionExpiresAt must be a valid date' });
      }
      changes.subscriptionExpiresAt = date;
      business.subscriptionExpiresAt = date;
      business.subscriptionEndsAt = date; // keep legacy field in sync
    }
    if (features && typeof features === 'object') {
      const allowed = ['pos', 'storefront', 'appointments', 'multiLocation', 'aiInsights'];
      const applied = {};
      allowed.forEach((key) => {
        if (typeof features[key] === 'boolean') {
          business.features = business.features || {};
          business.features[key] = features[key];
          applied[key] = features[key];
        }
      });
      if (Object.keys(applied).length) changes.features = applied;
    }

    if (!Object.keys(changes).length) {
      return res.status(400).json({ message: 'Nothing to update' });
    }

    await business.save();

    await audit(req, {
      action: 'tenant.subscription_change',
      targetTenantId: business._id,
      reason: reason || undefined,
      metadata: { changes },
    });

    res.json({
      tenant: {
        id: business._id,
        plan: business.plan,
        subscriptionExpiresAt: business.subscriptionExpiresAt,
        features: business.features,
      },
    });
  } catch (error) {
    console.error('Platform subscription update error:', error.message);
    res.status(500).json({ message: 'Failed to update tenant subscription' });
  }
};

// POST /api/platform/tenants/:tenantId/impersonate
exports.impersonate = async (req, res) => {
  try {
    const readOnly = req.body?.readOnly === true;
    const reason = String(req.body?.reason || '').trim();

    const business = await Business.findById(req.params.tenantId);
    if (!business) return res.status(404).json({ message: 'Tenant not found' });

    const owner = await User.findById(business.ownerId).select('-password');
    if (!owner || owner.isActive === false) {
      return res.status(409).json({ message: 'Tenant owner account is not active' });
    }

    const token = jwt.sign(
      {
        id: owner._id,
        scope: 'impersonation',
        tenantId: business._id,
        impersonatedBy: req.platformAdmin._id,
        readOnly,
      },
      process.env.JWT_SECRET,
      { expiresIn: IMPERSONATION_TTL }
    );

    await audit(req, {
      action: 'tenant.impersonate',
      targetTenantId: business._id,
      reason: reason || undefined,
      metadata: { readOnly, asUser: owner.email, expiresIn: IMPERSONATION_TTL },
    });

    const rootDomain = process.env.PLATFORM_ROOT_DOMAIN || 'mybiz.com';
    const isProd = process.env.NODE_ENV === 'production';
    const storefrontUrl = business.subdomain
      ? `${isProd ? 'https' : 'http'}://${business.subdomain}.${rootDomain}${isProd ? '' : ':5173'}`
      : null;
    const clientBase = process.env.CLIENT_URL || 'http://localhost:5173';

    res.json({
      token,
      expiresInSeconds: 15 * 60,
      readOnly,
      tenant: { id: business._id, name: business.name, subdomain: business.subdomain },
      impersonatedAs: { id: owner._id, name: owner.name, email: owner.email },
      dashboardUrl: `${clientBase}/dashboard`,
      storefrontUrl,
    });
  } catch (error) {
    console.error('Platform impersonate error:', error.message);
    res.status(500).json({ message: 'Failed to start impersonation session' });
  }
};

// GET /api/platform/payments/daraja-logs
exports.listDarajaLogs = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const status = String(req.query.status || '').trim().toLowerCase();

    const filter = {};
    if (status === 'failed') {
      filter.$or = [{ status: 'Failed' }, { resultCode: { $ne: 0, $exists: true } }];
    } else if (status === 'completed' || status === 'success') {
      filter.$or = [{ status: 'Success' }, { resultCode: 0 }];
    } else if (status === 'pending') {
      filter.status = 'Pending';
    }

    const [total, logs] = await Promise.all([
      Mpesa.countDocuments(filter),
      Mpesa.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('businessId', 'name subdomain')
        .populate('owner', 'name email')
        .lean(),
    ]);

    res.json({ logs, total, page, limit, pages: Math.ceil(total / limit) });
  } catch (error) {
    console.error('Platform daraja logs error:', error.message);
    res.status(500).json({ message: 'Failed to load Daraja logs' });
  }
};

// POST /api/platform/payments/daraja-logs/:id/requery
exports.requeryDarajaLog = async (req, res) => {
  try {
    const log = await Mpesa.findById(req.params.id);
    if (!log) return res.status(404).json({ message: 'Transaction not found' });
    if (!log.checkoutRequestID) {
      return res.status(400).json({ message: 'Transaction has no checkoutRequestID to re-query' });
    }

    try {
      const result = await queryStatus(log.checkoutRequestID);
      const resultCode = result?.ResultCode ?? result?.resultCode;
      log.resultCode = resultCode;
      log.resultDesc = result?.ResultDesc || result?.resultDesc || log.resultDesc;
      log.status = resultCode === 0 ? 'Success' : 'Failed';
      log.errorCode = resultCode === 0 ? undefined : resultCode;
      await log.save();

      await audit(req, {
        action: 'payment.daraja_requery',
        targetTenantId: log.businessId,
        metadata: { mpesaId: log._id, checkoutRequestID: log.checkoutRequestID, resultCode },
      });

      res.json({ log });
    } catch (queryError) {
      await audit(req, {
        action: 'payment.daraja_requery',
        targetTenantId: log.businessId,
        metadata: {
          mpesaId: log._id,
          checkoutRequestID: log.checkoutRequestID,
          error: queryError.message,
        },
      });
      res.status(502).json({ message: queryError.message || 'M-Pesa status query failed' });
    }
  } catch (error) {
    console.error('Platform daraja requery error:', error.message);
    res.status(500).json({ message: 'Failed to re-query transaction' });
  }
};

// GET /api/platform/audit-logs
exports.listAuditLogs = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const action = String(req.query.action || '').trim();

    const filter = {};
    if (action) filter.action = action;

    const [total, logs] = await Promise.all([
      PlatformAuditLog.countDocuments(filter),
      PlatformAuditLog.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('actorId', 'name email')
        .populate('targetTenantId', 'name subdomain')
        .lean(),
    ]);

    res.json({ logs, total, page, limit, pages: Math.ceil(total / limit) });
  } catch (error) {
    console.error('Platform audit logs error:', error.message);
    res.status(500).json({ message: 'Failed to load audit logs' });
  }
};
