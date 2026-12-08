const mongoose = require('mongoose');

/**
 * A single M-Pesa (Daraja STK Push) payment attempt for a POS sale.
 *
 * Payment tracking is separate from the sale so a lost callback can be
 * reconciled against Safaricom without mutating the sale's audit trail by
 * hand. One sale payment row maps to one CheckoutRequestID.
 */
const posPaymentSchema = new mongoose.Schema(
  {
    businessId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      required: true,
      index: true,
    },
    saleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PosSale',
      required: true,
      index: true,
    },
    paymentId: { type: String, required: true, trim: true },
    method: { type: String, default: 'mpesa' },
    amount: { type: Number, required: true, min: 0.01 },
    phone: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ['pending', 'success', 'failed', 'cancelled'],
      default: 'pending',
      index: true,
    },
    accountReference: { type: String, trim: true },
    transactionDesc: { type: String, trim: true },
    merchantRequestId: { type: String, trim: true },
    checkoutRequestId: { type: String, trim: true },
    resultCode: { type: Number },
    resultDesc: { type: String, trim: true },
    mpesaReceiptNumber: { type: String, trim: true },
    rawCallback: { type: mongoose.Schema.Types.Mixed },
    initiatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    verifiedAt: { type: Date },
    reconciledAt: { type: Date },
    reconciliationNote: { type: String, trim: true },
  },
  { timestamps: true }
);

posPaymentSchema.index({ checkoutRequestId: 1 }, { unique: true, sparse: true });
posPaymentSchema.index({ businessId: 1, status: 1, createdAt: -1 });
posPaymentSchema.index({ businessId: 1, saleId: 1 });
posPaymentSchema.index({ mpesaReceiptNumber: 1 }, { sparse: true });

module.exports = mongoose.model('PosPayment', posPaymentSchema);
