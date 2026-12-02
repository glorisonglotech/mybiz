const Expense = require('../models/expense');
const { recordLedgerEntry, removeLedgerEntriesFor } = require('../services/financialLedger');

/**
 * Expense endpoints — tenant scoped and ledger-synchronised.
 * Creating/updating/deleting an expense keeps the ledger in step so
 * profit reports stay correct.
 */

const handleError = (res, error) => {
  const status = error.status || (error.name === 'ValidationError' ? 400 : 500);
  if (status >= 500) console.error('Expense error:', error);
  res.status(status).json({ error: error.message || 'Expense request failed' });
};

const validateAmount = (value) => {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) {
    const error = new Error('Amount must be a positive number');
    error.status = 400;
    throw error;
  }
  if (amount > 100000000) {
    const error = new Error('Amount exceeds the maximum allowed expense');
    error.status = 400;
    throw error;
  }
  return Math.round(amount * 100) / 100;
};

exports.createExpense = async (req, res) => {
  try {
    const { amount, category, date, notes } = req.body;
    // Older clients send `description` instead of `title`.
    const title = String(req.body.title || req.body.description || '').trim();
    if (!title) {
      return res.status(400).json({ error: 'Expense title is required' });
    }

    const expense = await Expense.create({
      businessId: req.businessId,
      userId: req.user._id,
      title,
      amount: validateAmount(amount),
      category: String(category || 'other_expense').trim(),
      date: date ? new Date(date) : new Date(),
      notes,
    });

    await recordLedgerEntry({
      businessId: req.businessId,
      userId: req.user._id,
      type: 'expense',
      amount: expense.amount,
      description: expense.title,
      category: expense.category,
      reference: `expense:${expense._id}`,
      notes: expense.notes,
      date: expense.date,
    });

    res.status(201).json({ message: 'Expense created successfully', expense });
  } catch (error) {
    handleError(res, error);
  }
};

exports.getAllExpenses = async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 200);
    const filter = { businessId: req.businessId };

    if (req.query.category) filter.category = req.query.category;
    if (req.query.startDate || req.query.endDate) {
      filter.date = {};
      if (req.query.startDate) filter.date.$gte = new Date(req.query.startDate);
      if (req.query.endDate) filter.date.$lte = new Date(req.query.endDate);
    }

    const [expenses, total] = await Promise.all([
      Expense.find(filter).sort({ date: -1 }).skip((page - 1) * limit).limit(limit),
      Expense.countDocuments(filter),
    ]);

    res.set('X-Total-Count', String(total));
    res.json(expenses);
  } catch (error) {
    handleError(res, error);
  }
};

exports.getExpenseById = async (req, res) => {
  try {
    const expense = await Expense.findOne({ _id: req.params.id, businessId: req.businessId });
    if (!expense) return res.status(404).json({ error: 'Expense not found' });
    res.json(expense);
  } catch (error) {
    handleError(res, error);
  }
};

exports.updateExpense = async (req, res) => {
  try {
    const expense = await Expense.findOne({ _id: req.params.id, businessId: req.businessId });
    if (!expense) return res.status(404).json({ error: 'Expense not found' });

    if (req.body.title !== undefined) {
      const title = String(req.body.title).trim();
      if (!title) return res.status(400).json({ error: 'Expense title is required' });
      expense.title = title;
    }
    if (req.body.amount !== undefined) expense.amount = validateAmount(req.body.amount);
    if (req.body.category !== undefined) expense.category = String(req.body.category).trim();
    if (req.body.notes !== undefined) expense.notes = req.body.notes;
    if (req.body.date !== undefined) {
      const date = new Date(req.body.date);
      if (Number.isNaN(date.getTime())) return res.status(400).json({ error: 'Invalid expense date' });
      expense.date = date;
    }

    await expense.save();

    // Keep the ledger entry aligned with the edited expense.
    await recordLedgerEntry({
      businessId: req.businessId,
      userId: req.user._id,
      type: 'expense',
      amount: expense.amount,
      description: expense.title,
      category: expense.category,
      reference: `expense:${expense._id}`,
      notes: expense.notes,
      date: expense.date,
    });

    res.json({ message: 'Expense updated successfully', expense });
  } catch (error) {
    handleError(res, error);
  }
};

exports.deleteExpense = async (req, res) => {
  try {
    const expense = await Expense.findOneAndDelete({
      _id: req.params.id,
      businessId: req.businessId,
    });
    if (!expense) return res.status(404).json({ error: 'Expense not found' });

    await removeLedgerEntriesFor(req.businessId, `expense:${expense._id}`);
    res.json({ message: 'Expense deleted successfully' });
  } catch (error) {
    handleError(res, error);
  }
};
