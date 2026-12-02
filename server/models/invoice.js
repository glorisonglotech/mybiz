const mongoose = require('mongoose');

/**
 * Invoice — the financial document of record.
 *
 * Totals are computed on the server (services/invoiceMath) and stored, so a
 * report never has to trust a client-supplied amount. `businessId` is the
 * tenant boundary; `userId` records who created the document.
 */
const invoiceItemSchema = new mongoose.Schema(
  {
    description: { type: String, required: true, trim: true },
    quantity: { type: Number, required: true, min: 0.01 },
    unitPrice: { type: Number, required: true, min: 0 },
    lineTotal: { type: Number, required: true, min: 0 },
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
  },
  { _id: false }
);

const invoiceSchema = new mongoose.Schema(
  {
    businessId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },

    invoiceNumber: { type: String, required: true, trim: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
    customerName: { type: String, required: true, trim: true },
    clientEmail: { type: String, trim: true, lowercase: true },
    customerPhone: { type: String, trim: true },

    items: {
      type: [invoiceItemSchema],
      validate: {
        validator: (items) => Array.isArray(items) && items.length > 0,
        message: 'Invoice must have at least one line item',
      },
    },

    subtotal: { type: Number, required: true, min: 0, default: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    taxRate: { type: Number, default: 0, min: 0, max: 100 },
    taxAmount: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0, default: 0 },
    amountPaid: { type: Number, default: 0, min: 0 },
    balanceDue: { type: Number, default: 0, min: 0 },
    currency: { type: String, default: 'KES', uppercase: true },

    paymentStatus: {
      type: String,
      enum: ['unpaid', 'partial', 'paid', 'void'],
      default: 'unpaid',
      index: true,
    },
    payments: [
      {
        _id: false,
        amount: { type: Number, required: true, min: 0 },
        method: { type: String, trim: true, default: 'manual' },
        reference: { type: String, trim: true },
        receivedAt: { type: Date, default: Date.now },
        recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      },
    ],

    issuedDate: { type: Date, default: Date.now },
    dueDate: { type: Date },
    notes: { type: String, trim: true },
    voidedAt: { type: Date },
  },
  { timestamps: true }
);

// Invoice numbers are unique per business, not globally.
invoiceSchema.index({ businessId: 1, invoiceNumber: 1 }, { unique: true });
invoiceSchema.index({ businessId: 1, paymentStatus: 1, issuedDate: -1 });

module.exports = mongoose.model('Invoice', invoiceSchema);
