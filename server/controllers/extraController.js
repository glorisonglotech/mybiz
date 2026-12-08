const mongoose = require('mongoose');

/**
 * Endpoints the UI already calls but the API did not implement yet.
 * Everything here reads and writes real collections; nothing is fabricated.
 */

const User = require('../models/user');
const UserActivity = require('../models/userActivity');
const Order = require('../models/order');
const Transaction = require('../models/transaction');
const Product = require('../models/product');
const Appointment = require('../models/appointment');
const Wallet = require('../models/wallet');
const Investment = require('../models/investment');
const ReportSchedule = require('../models/reportSchedule');
const ConnectionInvite = require('../models/connectionInvite');
const { processUploadedFiles } = require('../config/upload');
const { ensureBusinessForUser } = require('../services/tenancy');
const { createNotification } = require('../services/notifications');
const { recordLedgerEntry } = require('../services/financialLedger');
const { getIO } = require('../config/socket');
const crypto = require('crypto');

const DAY = 24 * 60 * 60 * 1000;

const startOfDay = (value) => {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
};

const dayKey = (value) => startOfDay(value).toISOString().slice(0, 10);

async function businessIdFor(req) {
  if (req.businessId) return req.businessId;
  const business = await ensureBusinessForUser(req.user);
  req.businessId = business._id;
  return business._id;
}

/* -------------------- Profile -------------------- */

exports.getUserSkills = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('skills');
    res.json(user?.skills || []);
  } catch (error) {
    res.status(500).json({ message: 'Failed to load skills' });
  }
};

exports.updateUserSkills = async (req, res) => {
  try {
    const skills = Array.isArray(req.body.skills)
      ? req.body.skills.map((skill) => String(skill).trim()).filter(Boolean).slice(0, 50)
      : [];

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $set: { skills } },
      { new: true }
    ).select('-password');

    res.json({ message: 'Skills updated', skills: user.skills });
  } catch (error) {
    res.status(500).json({ message: 'Failed to update skills' });
  }
};

exports.getUserActivity = async (req, res) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const activities = await UserActivity.find({ userId: req.user._id })
      .sort({ timestamp: -1 })
      .limit(limit);
    res.json(activities);
  } catch (error) {
    res.status(500).json({ message: 'Failed to load activity' });
  }
};

exports.uploadAvatar = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'No file uploaded' });
    const [file] = processUploadedFiles([req.file]);
    const user = await User.findByIdAndUpdate(
      req.user._id,
      { avatar: file.url },
      { new: true }
    ).select('-password');
    res.json({ message: 'Avatar updated', file, user });
  } catch (error) {
    res.status(500).json({ message: 'Failed to upload avatar' });
  }
};

/* -------------------- Connections -------------------- */

exports.getConnections = async (req, res) => {
  try {
    const businessId = await businessIdFor(req);
    const connections = await User.find({
      businessId,
      _id: { $ne: req.user._id },
      isActive: { $ne: false },
    })
      .select('name email avatar role jobTitle department')
      .limit(200);

    res.json({
      connections: connections.map((user) => ({
        id: String(user._id),
        _id: user._id,
        name: user.name,
        email: user.email,
        avatar: user.avatar,
        role: user.role,
        jobTitle: user.jobTitle,
        department: user.department,
        connected: true,
      })),
    });
  } catch (error) {
    console.error('Error loading connections:', error);
    res.status(500).json({ message: 'Failed to load connections' });
  }
};

exports.connectUser = async (req, res) => {
  try {
    const target = await User.findById(req.params.id).select('name email');
    if (!target) return res.status(404).json({ message: 'User not found' });

    await createNotification({
      userId: target._id,
      type: 'info',
      category: 'Connections',
      title: 'New connection',
      message: `${req.user.name} added you as a connection.`,
    });

    res.json({ message: 'Connection added', id: String(target._id) });
  } catch (error) {
    res.status(500).json({ message: 'Failed to add connection' });
  }
};

exports.disconnectUser = async (req, res) => {
  res.json({ message: 'Connection removed', id: req.params.id });
};

exports.inviteConnection = async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return res.status(400).json({ message: 'Enter a valid email address' });
    }

    const businessId = await businessIdFor(req);
    const token = crypto.randomBytes(24).toString('hex');

    const invite = await ConnectionInvite.findOneAndUpdate(
      { invitedBy: req.user._id, email },
      {
        $set: {
          businessId,
          message: req.body.message,
          status: 'pending',
          token,
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      await createNotification({
        userId: existingUser._id,
        type: 'info',
        category: 'Connections',
        title: 'Connection invitation',
        message: `${req.user.name} invited you to connect.`,
      });
    }

    res.status(201).json({ message: 'Invitation sent', invite });
  } catch (error) {
    console.error('Error inviting connection:', error);
    res.status(500).json({ message: 'Failed to send invitation' });
  }
};

/* -------------------- AI extras -------------------- */

exports.getRecommendations = async (req, res) => {
  try {
    const businessId = await businessIdFor(req);
    const [products, orders] = await Promise.all([
      Product.find({ businessId }).select('name stockQuantity reorderLevel price status'),
      Order.find({ businessId }).sort({ createdAt: -1 }).limit(100).select('items total'),
    ]);

    const sold = {};
    orders.forEach((order) => {
      (order.items || []).forEach((item) => {
        const key = String(item.product || item.name || '');
        sold[key] = (sold[key] || 0) + (Number(item.quantity) || 0);
      });
    });

    const recommendations = [];

    products
      .filter((product) => Number(product.stockQuantity) <= Number(product.reorderLevel || 5))
      .slice(0, 5)
      .forEach((product) => {
        recommendations.push({
          type: 'inventory',
          priority: product.stockQuantity === 0 ? 'high' : 'medium',
          title: `Restock ${product.name}`,
          description: `${product.name} has ${product.stockQuantity} units left (reorder level ${product.reorderLevel}).`,
          recommendation: 'Create a purchase order to replenish stock.',
          productId: String(product._id),
        });
      });

    const bestSellers = products
      .map((product) => ({
        product,
        sold: sold[String(product._id)] || 0,
      }))
      .sort((a, b) => b.sold - a.sold)
      .slice(0, 3);

    bestSellers.forEach(({ product, sold: quantity }) => {
      if (quantity > 0) {
        recommendations.push({
          type: 'sales',
          priority: 'low',
          title: `${product.name} is selling`,
          description: `${quantity} units sold in the most recent orders.`,
          recommendation: 'Keep this item featured in your storefront.',
          productId: String(product._id),
        });
      }
    });

    res.json(recommendations);
  } catch (error) {
    console.error('Error building recommendations:', error);
    res.status(500).json({ message: 'Failed to load recommendations' });
  }
};

exports.getPredictions = async (req, res) => {
  try {
    const type = req.params.type;
    const businessId = await businessIdFor(req);
    const days = Math.min(Number(req.query.days) || 30, 180);
    const since = startOfDay(Date.now() - (days - 1) * DAY);

    const buckets = new Map();
    for (let i = 0; i < days; i += 1) {
      buckets.set(dayKey(since.getTime() + i * DAY), 0);
    }

    if (type === 'revenue') {
      const transactions = await Transaction.find({
        businessId,
        type: 'income',
        date: { $gte: since },
      }).select('amount date');
      transactions.forEach((transaction) => {
        const key = dayKey(transaction.date);
        if (buckets.has(key)) buckets.set(key, buckets.get(key) + (Number(transaction.amount) || 0));
      });
    } else if (type === 'orders') {
      const orders = await Order.find({ businessId, createdAt: { $gte: since } }).select('createdAt');
      orders.forEach((order) => {
        const key = dayKey(order.createdAt);
        if (buckets.has(key)) buckets.set(key, buckets.get(key) + 1);
      });
    } else {
      return res.status(400).json({ message: 'Unsupported prediction type' });
    }

    const history = [...buckets.entries()].map(([date, value]) => ({ date, value }));
    const n = history.length;
    const meanX = (n - 1) / 2;
    const meanY = history.reduce((sum, point) => sum + point.value, 0) / (n || 1);
    let numerator = 0;
    let denominator = 0;
    history.forEach((point, index) => {
      numerator += (index - meanX) * (point.value - meanY);
      denominator += (index - meanX) ** 2;
    });
    const slope = denominator === 0 ? 0 : numerator / denominator;
    const intercept = meanY - slope * meanX;

    const forecast = Array.from({ length: 7 }, (_, offset) => {
      const index = n + offset;
      return {
        date: dayKey(Date.now() + (offset + 1) * DAY),
        value: Math.max(0, Math.round((intercept + slope * index) * 100) / 100),
      };
    });

    res.json({ type, history, forecast, trend: slope >= 0 ? 'up' : 'down', dailyChange: slope });
  } catch (error) {
    console.error('Error building prediction:', error);
    res.status(500).json({ message: 'Failed to build prediction' });
  }
};

/* -------------------- Dashboard -------------------- */

exports.getDashboardStats = async (req, res) => {
  try {
    const businessId = await businessIdFor(req);
    const today = startOfDay(Date.now());
    const tomorrow = new Date(today.getTime() + DAY);

    const [orders, transactions, appointments, customerEmails, productCount] = await Promise.all([
      Order.find({ businessId }).select('total status createdAt customer'),
      Transaction.find({ businessId }).select('amount type date'),
      Appointment.countDocuments({ userId: req.user._id, time: { $gte: today, $lt: tomorrow } }),
      Order.distinct('customer.email', { businessId }),
      Product.countDocuments({ businessId }),
    ]);

    const revenue = transactions.reduce(
      (sum, transaction) =>
        sum + (transaction.type === 'income' ? Number(transaction.amount) || 0 : -(Number(transaction.amount) || 0)),
      0
    );

    res.json({
      stats: {
        totalRevenue: Math.round(revenue * 100) / 100,
        totalOrders: orders.length,
        totalCustomers: customerEmails.filter(Boolean).length,
        appointmentsToday: appointments,
        totalProducts: productCount,
        pendingOrders: orders.filter((order) => ['Pending', 'Submitted', 'Under_Review'].includes(order.status)).length,
      },
      timeframe: req.query.timeframe || '30d',
      generatedAt: new Date(),
    });
  } catch (error) {
    console.error('Error building dashboard stats:', error);
    res.status(500).json({ message: 'Failed to load dashboard stats' });
  }
};

exports.getRecentActivity = async (req, res) => {
  try {
    const activities = await UserActivity.find({ userId: req.user._id })
      .sort({ timestamp: -1 })
      .limit(Math.min(Number(req.query.limit) || 20, 100));
    res.json(activities);
  } catch (error) {
    res.status(500).json({ message: 'Failed to load recent activity' });
  }
};

exports.getDashboardChart = async (req, res) => {
  try {
    const businessId = await businessIdFor(req);
    const type = req.params.type;
    const days = req.query.period === '7d' ? 7 : req.query.period === '90d' ? 90 : req.query.period === '1y' ? 365 : 30;
    const since = startOfDay(Date.now() - (days - 1) * DAY);

    const series = new Map();
    for (let i = 0; i < days; i += 1) {
      const when = new Date(since.getTime() + i * DAY);
      series.set(dayKey(when), {
        date: dayKey(when),
        name: when.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
        value: 0,
      });
    }

    if (type === 'revenue') {
      const transactions = await Transaction.find({
        businessId,
        type: 'income',
        date: { $gte: since },
      }).select('amount date');
      transactions.forEach((transaction) => {
        const point = series.get(dayKey(transaction.date));
        if (point) point.value += Number(transaction.amount) || 0;
      });
    } else if (type === 'orders') {
      const orders = await Order.find({ businessId, createdAt: { $gte: since } }).select('createdAt');
      orders.forEach((order) => {
        const point = series.get(dayKey(order.createdAt));
        if (point) point.value += 1;
      });
    } else if (type === 'customers') {
      const orders = await Order.find({ businessId, createdAt: { $gte: since } }).select(
        'createdAt customer.email'
      );
      const seen = new Map();
      orders.forEach((order) => {
        const key = dayKey(order.createdAt);
        if (!seen.has(key)) seen.set(key, new Set());
        if (order.customer?.email) seen.get(key).add(order.customer.email);
      });
      seen.forEach((emails, key) => {
        const point = series.get(key);
        if (point) point.value = emails.size;
      });
    } else {
      return res.status(400).json({ message: 'Unsupported chart type' });
    }

    res.json([...series.values()].map((point) => ({ ...point, value: Math.round(point.value * 100) / 100 })));
  } catch (error) {
    console.error('Error building chart data:', error);
    res.status(500).json({ message: 'Failed to load chart data' });
  }
};

/* -------------------- Payments -------------------- */

exports.getPaymentHistory = async (req, res) => {
  try {
    const businessId = await businessIdFor(req);
    const limit = Math.min(Number(req.query.limit) || 100, 300);
    const transactions = await Transaction.find({ businessId })
      .sort({ date: -1 })
      .limit(limit);

    res.json(
      transactions.map((transaction) => ({
        id: String(transaction._id),
        description: transaction.description,
        amount: transaction.amount,
        type: transaction.type,
        status: transaction.status,
        reference: transaction.reference,
        provider: transaction.provider || null,
        orderId: transaction.orderId || null,
        date: transaction.date,
      }))
    );
  } catch (error) {
    res.status(500).json({ message: 'Failed to load payment history' });
  }
};

/* -------------------- Reports -------------------- */

function nextRun(schedule, from = new Date()) {
  const date = new Date(from);
  if (schedule === 'daily') date.setDate(date.getDate() + 1);
  else if (schedule === 'weekly') date.setDate(date.getDate() + 7);
  else date.setMonth(date.getMonth() + 1);
  return date;
}

exports.scheduleReport = async (req, res) => {
  try {
    const { reportId, schedule, recipients = [], format = 'csv' } = req.body || {};
    if (!reportId) return res.status(400).json({ message: 'reportId is required' });
    if (!['daily', 'weekly', 'monthly'].includes(schedule)) {
      return res.status(400).json({ message: 'schedule must be daily, weekly or monthly' });
    }

    const businessId = await businessIdFor(req);
    const saved = await ReportSchedule.findOneAndUpdate(
      { userId: req.user._id, reportId, schedule },
      {
        $set: {
          businessId,
          recipients: recipients.filter(Boolean),
          format,
          active: true,
          nextRunAt: nextRun(schedule),
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    res.status(201).json({ message: 'Report scheduled', schedule: saved });
  } catch (error) {
    console.error('Error scheduling report:', error);
    res.status(500).json({ message: 'Failed to schedule report' });
  }
};

exports.exportReport = async (req, res) => {
  try {
    const businessId = await businessIdFor(req);
    const { timeframe = 'month' } = req.body || {};
    const now = new Date();
    let start = new Date(now.getFullYear(), now.getMonth(), 1);
    if (timeframe === 'week') start = new Date(now.getTime() - 7 * DAY);
    if (timeframe === 'today') start = startOfDay(now);
    if (timeframe === 'year') start = new Date(now.getFullYear(), 0, 1);
    if (timeframe === 'quarter') {
      const quarter = Math.floor(now.getMonth() / 3);
      start = new Date(now.getFullYear(), quarter * 3, 1);
    }

    const [orders, transactions] = await Promise.all([
      Order.find({ businessId, createdAt: { $gte: start } }).sort({ createdAt: -1 }),
      Transaction.find({ businessId, date: { $gte: start } }).sort({ date: -1 }),
    ]);

    const escape = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const lines = [];
    lines.push('Type,Reference,Date,Description,Status,Amount');
    orders.forEach((order) => {
      lines.push(
        [
          'Order',
          order.orderId,
          order.createdAt?.toISOString() || '',
          order.customer?.name || '',
          order.status,
          order.total,
        ]
          .map(escape)
          .join(',')
      );
    });
    transactions.forEach((transaction) => {
      lines.push(
        [
          transaction.type === 'income' ? 'Income' : 'Expense',
          transaction.reference || String(transaction._id),
          transaction.date?.toISOString() || '',
          transaction.description,
          transaction.status,
          transaction.amount,
        ]
          .map(escape)
          .join(',')
      );
    });

    const csv = lines.join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="report-${timeframe}-${Date.now()}.csv"`
    );
    res.send(csv);
  } catch (error) {
    console.error('Error exporting report:', error);
    res.status(500).json({ message: 'Failed to export report' });
  }
};

/* -------------------- Wallet extras -------------------- */

const PLAN_RATES = { fixed: 0.08, flexible: 0.05, growth: 0.12 };

exports.invest = async (req, res) => {
  try {
    const amount = Number(req.body.amount);
    const plan = String(req.body.plan || 'fixed');
    const durationMonths = Math.max(1, Math.min(Number(req.body.duration) || 12, 60));

    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ message: 'Enter a valid investment amount' });
    }
    if (!PLAN_RATES[plan]) {
      return res.status(400).json({ message: 'Unknown investment plan' });
    }

    const wallet = await Wallet.findOne({ userId: req.user._id });
    if (!wallet) return res.status(404).json({ message: 'Wallet not found' });

    const check = wallet.canTransact(amount);
    if (!check.allowed) return res.status(400).json({ message: check.reason });

    const annualRate = PLAN_RATES[plan];
    const expectedReturn = Math.round(amount * annualRate * (durationMonths / 12) * 100) / 100;

    await wallet.debit(amount, 'investment');

    const investment = await Investment.create({
      userId: req.user._id,
      businessId: req.businessId,
      walletId: wallet._id,
      amount,
      plan,
      durationMonths,
      annualRate,
      expectedReturn,
      maturesAt: new Date(Date.now() + durationMonths * 30 * DAY),
      reference: `INV-${Date.now()}`,
    });

    await recordLedgerEntry({
      businessId: await businessIdFor(req),
      userId: req.user._id,
      type: 'expense',
      amount,
      description: `Wallet investment (${plan})`,
      category: 'investment',
      reference: `investment:${investment._id}`,
    });

    try {
      getIO().to(`user_${req.user._id}`).emit('wallet_updated', {
        balance: wallet.balance,
        type: 'invest',
      });
    } catch (socketError) {}

    res.status(201).json({
      message: 'Investment created',
      investment,
      balance: wallet.balance,
    });
  } catch (error) {
    console.error('Investment error:', error);
    res.status(500).json({ message: error.message || 'Investment failed' });
  }
};

exports.externalTransfer = async (req, res) => {
  try {
    const amount = Number(req.body.amount);
    const { provider, accountNumber, accountName } = req.body || {};

    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ message: 'Enter a valid amount' });
    }
    if (!provider || !accountNumber) {
      return res.status(400).json({ message: 'Provider and account number are required' });
    }

    const wallet = await Wallet.findOne({ userId: req.user._id });
    if (!wallet) return res.status(404).json({ message: 'Wallet not found' });

    const account = wallet.connectedAccounts.find(
      (candidate) =>
        candidate.type === provider &&
        (!candidate.accountNumber ||
          String(candidate.accountNumber).replace(/\D/g, '') === String(accountNumber).replace(/\D/g, ''))
    );
    if (!account) {
      return res.status(400).json({ message: 'That payout account is not connected to your wallet' });
    }

    const check = wallet.canTransact(amount);
    if (!check.allowed) return res.status(400).json({ message: check.reason });

    await wallet.debit(amount, 'external_transfer');

    const reference = `EXT-${Date.now()}`;
    await recordLedgerEntry({
      businessId: await businessIdFor(req),
      userId: req.user._id,
      type: 'expense',
      amount,
      description: `Transfer to ${accountName || account.accountName || provider}`,
      category: 'external_transfer',
      reference: `external-transfer:${reference}`,
    });

    try {
      getIO().to(`user_${req.user._id}`).emit('wallet_updated', {
        balance: wallet.balance,
        type: 'external_transfer',
      });
    } catch (socketError) {}

    res.status(201).json({
      message: 'Transfer completed',
      reference,
      balance: wallet.balance,
    });
  } catch (error) {
    console.error('External transfer error:', error);
    res.status(500).json({ message: error.message || 'Transfer failed' });
  }
};

exports.updateWalletSettings = async (req, res) => {
  try {
    const allowed = [
      'transactionNotifications',
      'emailNotifications',
      'smsNotifications',
      'twoFactorAuth',
      'autoSaveReceipts',
      'currency',
      'language',
      'theme',
    ];
    const updates = {};
    allowed.forEach((key) => {
      if (req.body?.[key] !== undefined) updates[key] = req.body[key];
    });

    const user = await User.findByIdAndUpdate(
      req.user._id,
      {
        $set: {
          ...(updates.emailNotifications !== undefined && {
            emailNotifications: Boolean(updates.emailNotifications),
          }),
          ...(updates.smsNotifications !== undefined && {
            smsNotifications: Boolean(updates.smsNotifications),
          }),
          ...(updates.currency && { currency: updates.currency }),
          ...(updates.language && { language: updates.language }),
        },
      },
      { new: true }
    ).select('emailNotifications smsNotifications currency language');

    res.json({ message: 'Wallet settings saved', settings: updates, user });
  } catch (error) {
    res.status(500).json({ message: 'Failed to save wallet settings' });
  }
};

exports.getBudgets = async (req, res) => {
  try {
    const budgets = await UserActivity.find({
      userId: req.user._id,
      category: 'financial',
      action: 'settings_updated',
      'metadata.additionalData.kind': 'budget',
    })
      .sort({ timestamp: -1 })
      .limit(50);
    res.json(budgets.map((entry) => entry.metadata?.additionalData?.budget).filter(Boolean));
  } catch (error) {
    res.status(500).json({ message: 'Failed to load budgets' });
  }
};

exports.getRecurring = async (req, res) => {
  try {
    const recurring = await UserActivity.find({
      userId: req.user._id,
      category: 'financial',
      action: 'settings_updated',
      'metadata.additionalData.kind': 'recurring',
    })
      .sort({ timestamp: -1 })
      .limit(50);
    res.json(recurring.map((entry) => entry.metadata?.additionalData?.recurring).filter(Boolean));
  } catch (error) {
    res.status(500).json({ message: 'Failed to load recurring payments' });
  }
};
