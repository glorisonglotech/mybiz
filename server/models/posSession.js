const mongoose = require('mongoose');

/**
 * A cash-register shift. Expected cash is derived from the signed movement
 * log (opening float + money in - money out), never from a client-supplied
 * total, so a close always reconciles against real transactions.
 */
const movementSchema = new mongoose.Schema(
  {
    movementId: { type: String, required: true },
    type: {
      type: String,
      enum: ['opening', 'sale', 'refund', 'expense', 'withdrawal', 'deposit', 'adjustment'],
      required: true,
    },
    direction: { type: String, enum: ['in', 'out'], required: true },
    amount: { type: Number, required: true, min: 0.01 },
    method: { type: String, default: 'cash' },
    reason: { type: String, trim: true },
    reference: { type: String, trim: true },
    saleId: { type: mongoose.Schema.Types.ObjectId, ref: 'PosSale' },
    expenseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Expense' },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    userName: { type: String, trim: true },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const posSessionSchema = new mongoose.Schema(
  {
    businessId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      required: true,
      index: true,
    },
    registerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PosRegister',
      required: true,
    },
    locationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Location', index: true },
    openedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    openedByName: { type: String, trim: true },
    openedAt: { type: Date, default: Date.now },
    openingFloat: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['open', 'closed'], default: 'open', index: true },
    closedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    closedByName: { type: String, trim: true },
    closedAt: { type: Date },
    countedCash: { type: Number, min: 0 },
    expectedCash: { type: Number, min: 0 },
    discrepancy: { type: Number },
    notes: { type: String, trim: true, maxlength: 1000 },
    movements: { type: [movementSchema], default: [] },

    // Cached totals for fast shift summaries. Money in the register is always
    // recomputed from `movements` when closing.
    totalSales: { type: Number, default: 0, min: 0 },
    salesCount: { type: Number, default: 0, min: 0 },
    cashSales: { type: Number, default: 0, min: 0 },
    mpesaSales: { type: Number, default: 0, min: 0 },
    cardSales: { type: Number, default: 0, min: 0 },
    bankSales: { type: Number, default: 0, min: 0 },
    refundsTotal: { type: Number, default: 0, min: 0 },
    expensesTotal: { type: Number, default: 0, min: 0 },
    withdrawalsTotal: { type: Number, default: 0, min: 0 },
    depositsTotal: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

// A register can only have one open shift at a time.
posSessionSchema.index(
  { registerId: 1 },
  { unique: true, partialFilterExpression: { status: 'open' } }
);
posSessionSchema.index({ businessId: 1, status: 1, openedAt: -1 });
posSessionSchema.index({ businessId: 1, locationId: 1, openedAt: -1 });

module.exports = mongoose.model('PosSession', posSessionSchema);
