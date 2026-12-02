const Transaction = require('../models/transaction');

/**
 * Idempotent writes to the financial ledger.
 *
 * Every business event that moves money (invoice payment, expense, refund)
 * writes exactly one Transaction. The `(businessId, reference, type)` triple is
 * the idempotency key: replaying the same business event returns the existing
 * ledger entry instead of double counting revenue or expenses.
 */
async function recordLedgerEntry({
  businessId,
  userId,
  type,
  amount,
  description,
  category,
  reference,
  notes,
  date,
}) {
  if (!businessId) throw new Error('businessId is required for ledger entries');
  if (!['income', 'expense'].includes(type)) throw new Error('Invalid ledger entry type');

  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    throw new Error('Ledger amount must be greater than zero');
  }

  if (reference) {
    const existing = await Transaction.findOne({ businessId, reference: String(reference), type });
    if (existing) return { transaction: existing, created: false };
  }

  const transaction = await Transaction.create({
    businessId,
    userId,
    type,
    amount: Math.round(numericAmount * 100) / 100,
    description,
    category,
    status: 'completed',
    reference: reference ? String(reference) : undefined,
    notes,
    date: date || new Date(),
  });

  return { transaction, created: true };
}

/** Removes ledger entries that belong to a deleted source document. */
async function removeLedgerEntriesFor(businessId, reference) {
  const result = await Transaction.deleteMany({ businessId, reference: String(reference) });
  return result.deletedCount || 0;
}

module.exports = { recordLedgerEntry, removeLedgerEntriesFor };
