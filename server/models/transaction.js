const mongoose = require("mongoose");

const transactionSchema = new mongoose.Schema({
  businessId: { type: mongoose.Schema.Types.ObjectId, ref: "Business", index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  description: String,
  amount: Number,
  type: { type: String, enum: ["income", "expense"], required: true },
  category: String,
  status: { type: String, default: "completed" },
  reference: String,
  provider: String,
  providerRequestId: String,
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order" },
  notes: String,
  date: { type: Date, default: Date.now }
});

// Ledger lookups are always tenant scoped; reference powers idempotent writes.
transactionSchema.index({ businessId: 1, date: -1 });
transactionSchema.index({ businessId: 1, reference: 1, type: 1 });

module.exports = mongoose.model("Transaction", transactionSchema);
