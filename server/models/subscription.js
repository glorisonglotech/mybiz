const mongoose = require('mongoose');

const subscriptionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', index: true },
    plan: {
      type: String,
      enum: ['starter', 'professional', 'enterprise'],
      default: 'starter',
    },
    status: {
      type: String,
      enum: ['active', 'cancelled', 'pending_payment'],
      default: 'active',
    },
    startDate: { type: Date, default: Date.now },
    currentPeriodEnd: Date,
    cancelAtPeriodEnd: { type: Boolean, default: false },
    cancelledAt: Date,
    paymentMethod: {
      type: String,
      enum: ['wallet', 'mpesa', 'paypal', 'card', 'none'],
      default: 'none',
    },
    paymentReference: String,
  },
  { timestamps: true }
);

module.exports = mongoose.model('Subscription', subscriptionSchema);
