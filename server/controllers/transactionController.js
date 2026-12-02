const Transaction = require('../models/transaction');
const Invoice = require('../models/invoice');

/**
 * Ledger / transactions API — tenant scoped.
 *
 * Summaries are computed from stored ledger rows only. Amount formatting is
 * presentation: numeric values are always returned alongside so the client
 * never has to parse a currency string to do arithmetic.
 */

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
const formatKES = (amount) => `KES ${round2(amount).toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const errorStatus = (error) => error.status || (error.name === 'ValidationError' ? 400 : 500);

exports.getTransactions = async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 200);

    const filter = { businessId: req.businessId };
    if (req.query.type) filter.type = req.query.type;
    if (req.query.category) filter.category = req.query.category;
    if (req.query.startDate || req.query.endDate) {
      filter.date = {};
      if (req.query.startDate) filter.date.$gte = new Date(req.query.startDate);
      if (req.query.endDate) filter.date.$lte = new Date(req.query.endDate);
    }

    const [transactions, total] = await Promise.all([
      Transaction.find(filter)
        .sort({ date: -1 })
        .limit(limit)
        .skip((page - 1) * limit),
      Transaction.countDocuments(filter),
    ]);

    res.json({
      transactions,
      total,
      totalPages: Math.ceil(total / limit) || 1,
      currentPage: page,
    });
  } catch (error) {
    console.error('Error fetching transactions:', error.message);
    res.status(500).json({ error: 'Failed to fetch transactions' });
  }
};

exports.createTransaction = async (req, res) => {
  try {
    const { description, amount, type, category, status, reference, notes } = req.body;

    if (!description || amount === undefined || !type || !category) {
      return res.status(400).json({ error: 'Description, amount, type, and category are required' });
    }

    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({ error: 'Amount must be a positive number' });
    }
    if (parsedAmount > 10000000) {
      return res.status(400).json({ error: 'Amount exceeds maximum limit of KES 10,000,000' });
    }
    if (!['income', 'expense'].includes(type)) {
      return res.status(400).json({ error: 'Type must be either income or expense' });
    }

    const transaction = await Transaction.create({
      businessId: req.businessId,
      userId: req.user._id,
      description: String(description).trim(),
      amount: round2(parsedAmount),
      type,
      category: String(category).trim(),
      status: status || 'completed',
      reference,
      notes,
    });

    res.status(201).json({ message: 'Transaction created successfully', transaction });
  } catch (error) {
    console.error('Error creating transaction:', error.message);
    res.status(errorStatus(error)).json({ error: error.message || 'Failed to create transaction' });
  }
};

exports.getFinancialSummary = async (req, res) => {
  try {
    const now = new Date();
    const start = req.query.startDate
      ? new Date(req.query.startDate)
      : new Date(now.getFullYear(), now.getMonth(), 1);
    const end = req.query.endDate ? new Date(req.query.endDate) : now;

    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return res.status(400).json({ error: 'Invalid date range' });
    }

    const typeTotals = await Transaction.aggregate([
      { $match: { businessId: req.businessId, date: { $gte: start, $lte: end } } },
      { $group: { _id: '$type', total: { $sum: '$amount' } } },
    ]);

    const totalRevenue = typeTotals.find((row) => row._id === 'income')?.total || 0;
    const totalExpenses = typeTotals.find((row) => row._id === 'expense')?.total || 0;
    const netProfit = totalRevenue - totalExpenses;

    const pendingInvoices = await Invoice.find({
      businessId: req.businessId,
      paymentStatus: { $in: ['unpaid', 'partial'] },
    }).select('balanceDue totalAmount dueDate customerName invoiceNumber');

    const pendingInvoicesAmount = pendingInvoices.reduce(
      (sum, invoice) => sum + (invoice.balanceDue ?? invoice.totalAmount ?? 0),
      0
    );

    const recentTransactions = await Transaction.find({ businessId: req.businessId })
      .sort({ date: -1 })
      .limit(5)
      .select('description amount type category status date');

    res.json({
      // Human readable (kept for existing clients)
      totalRevenue: formatKES(totalRevenue),
      totalExpenses: formatKES(totalExpenses),
      netProfit: formatKES(netProfit),
      pendingInvoices: formatKES(pendingInvoicesAmount),
      // Machine readable
      totals: {
        revenue: round2(totalRevenue),
        expenses: round2(totalExpenses),
        profit: round2(netProfit),
        outstandingInvoices: round2(pendingInvoicesAmount),
        currency: req.business?.currency || 'KES',
      },
      pendingInvoiceCount: pendingInvoices.length,
      period: { start, end },
      recentTransactions: recentTransactions.map((t) => ({
        id: t._id,
        description: t.description,
        amount: formatKES(t.amount),
        amountValue: round2(t.amount),
        type: t.type,
        category: t.category,
        status: t.status,
        date: t.date,
      })),
    });
  } catch (error) {
    console.error('Error fetching financial summary:', error.message);
    res.status(500).json({ error: 'Failed to fetch financial summary' });
  }
};

const RESTRICTED_LEDGER_FIELDS = ['businessId', 'userId', 'reference'];

exports.updateTransaction = async (req, res) => {
  try {
    const updateData = { ...req.body };
    RESTRICTED_LEDGER_FIELDS.forEach((field) => delete updateData[field]);

    const transaction = await Transaction.findOneAndUpdate(
      { _id: req.params.id, businessId: req.businessId },
      updateData,
      { new: true, runValidators: true }
    );

    if (!transaction) return res.status(404).json({ error: 'Transaction not found' });
    res.json({ message: 'Transaction updated successfully', transaction });
  } catch (error) {
    console.error('Error updating transaction:', error.message);
    res.status(errorStatus(error)).json({ error: error.message || 'Failed to update transaction' });
  }
};

exports.deleteTransaction = async (req, res) => {
  try {
    const transaction = await Transaction.findOneAndDelete({
      _id: req.params.id,
      businessId: req.businessId,
    });
    if (!transaction) return res.status(404).json({ error: 'Transaction not found' });
    res.json({ message: 'Transaction deleted successfully' });
  } catch (error) {
    console.error('Error deleting transaction:', error.message);
    res.status(500).json({ error: 'Failed to delete transaction' });
  }
};

// Exported for callers that need the presentation helper (reports, PDFs).
exports.formatKES = formatKES;
