const mongoose = require('mongoose');

const investmentSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', index: true },
    walletId: { type: mongoose.Schema.Types.ObjectId, ref: 'Wallet' },
    amount: { type: Number, required: true, min: 0 },
    plan: { type: String, default: 'fixed' },
    durationMonths: { type: Number, default: 12 },
    annualRate: { type: Number, required: true },
    expectedReturn: { type: Number, required: true },
    status: { type: String, enum: ['active', 'matured', 'cancelled'], default: 'active' },
    reference: { type: String, unique: true, sparse: true },
    maturesAt: Date,
  },
  { timestamps: true }
);

investmentSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model('Investment', investmentSchema);
