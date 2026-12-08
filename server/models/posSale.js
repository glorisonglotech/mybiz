const mongoose = require('mongoose');

/**
 * PosSale — the immutable record of a counter transaction.
 *
 * Money is computed server side (services/posPricing) in integer cents and
 * stored in currency units. `businessId` is the tenant boundary. The
 * `(businessId, idempotencyKey)` unique index makes checkout safe to retry,
 * which is what lets the offline queue replay a sale without charging twice.
 */
const saleItemSchema = new mongoose.Schema(
  {
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
    name: { type: String, required: true, trim: true },
    sku: { type: String, trim: true },
    barcode: { type: String, trim: true },
    variationId: { type: mongoose.Schema.Types.ObjectId },
    variationName: { type: String, trim: true },
    variationSku: { type: String, trim: true },
    quantity: { type: Number, required: true, min: 0.001 },
    unitPrice: { type: Number, required: true, min: 0 },
    costPrice: { type: Number, default: 0, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    taxRate: { type: Number, default: 0, min: 0, max: 100 },
    taxAmount: { type: Number, default: 0, min: 0 },
    lineSubtotal: { type: Number, required: true, min: 0 },
    lineTotal: { type: Number, required: true, min: 0 },
    trackInventory: { type: Boolean, default: true },
  },
  { _id: false }
);

const salePaymentSchema = new mongoose.Schema(
  {
    paymentId: { type: String, required: true },
    method: {
      type: String,
      enum: ['cash', 'mpesa', 'card', 'bank', 'other'],
      required: true,
    },
    amount: { type: Number, required: true, min: 0.01 },
    // The part of this tender that actually pays the sale (tender minus change).
    // Revenue, cash-drawer totals and refunds use this, never the tendered sum.
    appliedAmount: { type: Number, min: 0, default: undefined },
    status: {
      type: String,
      enum: ['completed', 'pending', 'failed', 'refunded'],
      default: 'pending',
    },
    reference: { type: String, trim: true },
    phone: { type: String, trim: true },
    provider: { type: String, trim: true },
    providerRequestId: { type: String, trim: true },
    receiptNumber: { type: String, trim: true },
    paidAt: { type: Date },
  },
  { _id: false }
);

const refundSchema = new mongoose.Schema(
  {
    refundId: { type: String, required: true },
    amount: { type: Number, required: true, min: 0.01 },
    reason: { type: String, trim: true },
    method: {
      type: String,
      enum: ['cash', 'mpesa', 'card', 'bank', 'other'],
      default: 'cash',
    },
    items: {
      type: [
        {
          _id: false,
          productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
          variationName: { type: String },
          quantity: { type: Number, min: 0 },
          unitPrice: { type: Number, min: 0 },
        },
      ],
      default: [],
    },
    restocked: { type: Boolean, default: false },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const posSaleSchema = new mongoose.Schema(
  {
    businessId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      required: true,
      index: true,
    },
    locationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Location' },
    registerId: { type: mongoose.Schema.Types.ObjectId, ref: 'PosRegister' },
    sessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'PosSession' },
    saleNumber: { type: String, required: true, trim: true },
    receiptNumber: { type: String, required: true, trim: true },
    cashierId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    cashierName: { type: String, trim: true },

    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
    customerName: { type: String, trim: true },
    customerPhone: { type: String, trim: true },
    walkIn: { type: Boolean, default: true },

    items: {
      type: [saleItemSchema],
      validate: {
        validator: (items) => Array.isArray(items) && items.length > 0,
        message: 'A sale needs at least one item',
      },
    },

    subtotal: { type: Number, required: true, min: 0, default: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    taxRate: { type: Number, default: 0, min: 0, max: 100 },
    taxAmount: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0, default: 0 },
    paidAmount: { type: Number, default: 0, min: 0 },
    changeAmount: { type: Number, default: 0, min: 0 },
    currency: { type: String, default: 'KES', uppercase: true },

    payments: { type: [salePaymentSchema], default: [] },
    refunds: { type: [refundSchema], default: [] },
    refundedAmount: { type: Number, default: 0, min: 0 },

    status: {
      type: String,
      enum: [
        'processing',
        'awaiting_payment',
        'completed',
        'partially_refunded',
        'refunded',
        'voided',
        'failed',
      ],
      default: 'processing',
      index: true,
    },
    failureReason: { type: String, trim: true },

    idempotencyKey: { type: String, required: true, trim: true, maxlength: 128 },
    offlineId: { type: String, trim: true, maxlength: 128 },
    source: { type: String, enum: ['online', 'offline', 'sync'], default: 'online' },
    clientCreatedAt: { type: Date },
    syncedAt: { type: Date },

    stockRestored: { type: Boolean, default: false },
    statsApplied: { type: Boolean, default: false },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },

    notes: { type: String, trim: true },
    voidedAt: { type: Date },
    voidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    voidReason: { type: String, trim: true },
  },
  { timestamps: true }
);

// Retrying a checkout (or replaying an offline queue) returns the first sale.
posSaleSchema.index({ businessId: 1, idempotencyKey: 1 }, { unique: true });
posSaleSchema.index({ businessId: 1, saleNumber: 1 }, { unique: true });
posSaleSchema.index({ businessId: 1, receiptNumber: 1 }, { unique: true });
posSaleSchema.index(
  { businessId: 1, offlineId: 1 },
  { unique: true, partialFilterExpression: { offlineId: { $type: 'string' } } }
);
posSaleSchema.index({ businessId: 1, createdAt: -1 });
posSaleSchema.index({ businessId: 1, locationId: 1, createdAt: -1 });
posSaleSchema.index({ businessId: 1, status: 1, createdAt: -1 });
posSaleSchema.index({ businessId: 1, customerId: 1, createdAt: -1 });
posSaleSchema.index({ businessId: 1, sessionId: 1, createdAt: -1 });

module.exports = mongoose.model('PosSale', posSaleSchema);
