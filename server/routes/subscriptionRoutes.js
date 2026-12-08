const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/authMiddleware');
const { requireTenant } = require('../middlewares/tenantMiddleware');
const Subscription = require('../models/subscription');
const Wallet = require('../models/wallet');
const Product = require('../models/product');
const TeamMember = require('../models/team');
const UserActivity = require('../models/userActivity');
const { recordLedgerEntry } = require('../services/financialLedger');

/**
 * Plans are defined server side so the browser cannot invent a price or limit.
 * `-1` means unlimited.
 */
const PLANS = {
  starter: {
    id: 'starter',
    name: 'Starter',
    price: 0,
    currency: 'KES',
    billing: 'Free Forever',
    limits: { products: 100, teamMembers: 5, apiCalls: 5000 },
  },
  professional: {
    id: 'professional',
    name: 'Professional',
    price: 2999,
    currency: 'KES',
    billing: 'KES 2,999/month',
    limits: { products: -1, teamMembers: -1, apiCalls: -1 },
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
    price: null,
    currency: 'KES',
    billing: 'Custom Pricing',
    limits: { products: -1, teamMembers: -1, apiCalls: -1 },
  },
};

const addMonths = (date, months) => {
  const next = new Date(date);
  next.setMonth(next.getMonth() + months);
  return next;
};

async function getOrCreateSubscription(req) {
  let subscription = await Subscription.findOne({ userId: req.user._id });
  if (!subscription) {
    subscription = await Subscription.create({
      userId: req.user._id,
      businessId: req.businessId,
      plan: 'starter',
      status: 'active',
      startDate: new Date(),
      currentPeriodEnd: addMonths(new Date(), 1),
      paymentMethod: 'none',
    });
  } else if (!subscription.businessId && req.businessId) {
    subscription.businessId = req.businessId;
    await subscription.save();
  }
  return subscription;
}

function toClient(subscription) {
  return {
    plan: subscription.plan,
    status: subscription.status,
    startDate: subscription.startDate,
    nextBilling: subscription.currentPeriodEnd,
    cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
    price: PLANS[subscription.plan]?.price ?? 0,
    paymentMethod: subscription.paymentMethod,
  };
}

router.use(protect, requireTenant);

// GET /api/subscriptions/current
router.get('/current', async (req, res) => {
  try {
    const subscription = await getOrCreateSubscription(req);
    res.json({ success: true, subscription: toClient(subscription) });
  } catch (error) {
    console.error('Error loading subscription:', error);
    res.status(500).json({ message: 'Failed to load subscription' });
  }
});

// GET /api/subscriptions/plans
router.get('/plans', (req, res) => {
  res.json({ success: true, data: Object.values(PLANS) });
});

// GET /api/subscriptions/usage - computed from the real collections
router.get('/usage', async (req, res) => {
  try {
    const subscription = await getOrCreateSubscription(req);
    const plan = PLANS[subscription.plan] || PLANS.starter;

    const [products, teamMembers, apiCalls] = await Promise.all([
      Product.countDocuments({ businessId: req.businessId }),
      TeamMember.countDocuments({ businessId: req.businessId }),
      UserActivity.countDocuments({
        userId: req.user._id,
        timestamp: { $gte: addMonths(new Date(), -1) },
      }),
    ]);

    res.json({
      plan: subscription.plan,
      usage: { products, teamMembers, apiCalls, storage: 0 },
      limits: plan.limits,
    });
  } catch (error) {
    console.error('Error loading usage:', error);
    res.status(500).json({ message: 'Failed to load usage' });
  }
});

// POST /api/subscriptions/activate - free plan activation
router.post('/activate', async (req, res) => {
  try {
    const planId = req.body?.planId;
    if (!PLANS[planId]) return res.status(400).json({ message: 'Unknown plan' });
    if (planId !== 'starter') {
      return res.status(400).json({ message: 'Paid plans are activated through /upgrade' });
    }

    const subscription = await getOrCreateSubscription(req);
    subscription.plan = 'starter';
    subscription.status = 'active';
    subscription.cancelAtPeriodEnd = false;
    subscription.currentPeriodEnd = addMonths(new Date(), 1);
    subscription.paymentMethod = 'none';
    await subscription.save();

    res.json({ success: true, subscription: toClient(subscription) });
  } catch (error) {
    console.error('Error activating plan:', error);
    res.status(500).json({ message: 'Failed to activate plan' });
  }
});

// POST /api/subscriptions/upgrade - paid with the business wallet
async function upgradePlan(req, res) {
  try {
    const planId = req.body?.planId;
    if (!PLANS[planId]) return res.status(400).json({ message: 'Unknown plan' });
    if (planId === 'enterprise') {
      return res.status(400).json({ message: 'Contact sales for the Enterprise plan' });
    }
    if (planId === 'starter') {
      const free = await getOrCreateSubscription(req);
      free.plan = 'starter';
      free.status = 'active';
      free.cancelAtPeriodEnd = false;
      free.currentPeriodEnd = addMonths(new Date(), 1);
      await free.save();
      return res.json({ success: true, subscription: toClient(free) });
    }

    const subscription = await getOrCreateSubscription(req);
    if (subscription.plan === planId && subscription.status === 'active') {
      return res.json({ success: true, subscription: toClient(subscription), alreadyActive: true });
    }

    const plan = PLANS[planId];
    const wallet = await Wallet.findOne({ userId: req.user._id });
    if (!wallet) {
      return res.status(400).json({ message: 'A wallet is required to pay for this plan' });
    }

    const check = wallet.canTransact(plan.price);
    if (!check.allowed) {
      return res.status(400).json({
        message: `Wallet balance is not enough for this plan (${check.reason}). Top up your wallet first.`,
      });
    }

    await wallet.debit(plan.price, 'subscription');

    subscription.plan = planId;
    subscription.status = 'active';
    subscription.cancelAtPeriodEnd = false;
    subscription.startDate = new Date();
    subscription.currentPeriodEnd = addMonths(new Date(), 1);
    subscription.paymentMethod = 'wallet';
    subscription.paymentReference = `SUB-${Date.now()}`;
    await subscription.save();

    await recordLedgerEntry({
      businessId: req.businessId,
      userId: req.user._id,
      type: 'income',
      amount: plan.price,
      description: `${plan.name} subscription`,
      category: 'subscription',
      reference: `subscription:${subscription._id}:${subscription.currentPeriodEnd.toISOString().slice(0, 10)}`,
    });

    res.json({
      success: true,
      subscription: toClient(subscription),
      balance: wallet.balance,
    });
  } catch (error) {
    console.error('Error upgrading subscription:', error);
    res.status(500).json({ message: error.message || 'Failed to upgrade plan' });
  }
}

router.post('/upgrade', upgradePlan);
router.post('/subscribe', upgradePlan);

// POST /api/subscriptions/cancel
router.post('/cancel', async (req, res) => {
  try {
    const subscription = await getOrCreateSubscription(req);
    subscription.cancelAtPeriodEnd = true;
    subscription.cancelledAt = new Date();
    await subscription.save();
    res.json({
      success: true,
      subscription: toClient(subscription),
      message: 'Subscription will end at the close of the current billing period',
    });
  } catch (error) {
    console.error('Error cancelling subscription:', error);
    res.status(500).json({ message: 'Failed to cancel subscription' });
  }
});

// POST /api/subscriptions/payment-method
router.post('/payment-method', async (req, res) => {
  try {
    const method = req.body?.paymentMethod;
    const allowed = ['wallet', 'mpesa', 'paypal', 'card'];
    if (!allowed.includes(method)) {
      return res.status(400).json({ message: 'Unsupported payment method' });
    }

    const subscription = await getOrCreateSubscription(req);
    subscription.paymentMethod = method;
    await subscription.save();

    res.json({ success: true, paymentMethod: method });
  } catch (error) {
    res.status(500).json({ message: 'Failed to update payment method' });
  }
});

module.exports = router;
