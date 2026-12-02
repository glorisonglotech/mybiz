const mongoose = require('mongoose');

/**
 * Business is the tenant root of MyBiz.
 *
 * Every business document (customers, products, invoices, expenses,
 * transactions, orders...) belongs to exactly one Business via `businessId`.
 * Authorization is always resolved from the authenticated user's membership,
 * never from a client supplied id.
 */
const businessSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Business name is required'],
      trim: true,
      maxlength: 160,
    },
    slug: {
      type: String,
      trim: true,
      lowercase: true,
      index: true,
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },

    // Kenya-first defaults
    currency: { type: String, default: 'KES', uppercase: true, trim: true },
    timezone: { type: String, default: 'Africa/Nairobi' },
    locale: { type: String, default: 'en-KE' },
    taxRate: { type: Number, default: 16, min: 0, max: 100 }, // Kenya VAT standard rate
    taxLabel: { type: String, default: 'VAT' },
    taxEnabled: { type: Boolean, default: true },

    // Contact / profile
    email: { type: String, trim: true, lowercase: true },
    phone: { type: String, trim: true },
    address: { type: String, trim: true },
    city: { type: String, trim: true },
    country: { type: String, default: 'Kenya', trim: true },
    kraPin: { type: String, trim: true },
    logoUrl: { type: String, trim: true },

    // Commercial state
    plan: {
      type: String,
      enum: ['trial', 'starter', 'professional', 'business', 'enterprise'],
      default: 'trial',
    },
    planStatus: {
      type: String,
      enum: ['trialing', 'active', 'past_due', 'canceled', 'suspended'],
      default: 'trialing',
    },
    trialEndsAt: { type: Date },
    subscriptionEndsAt: { type: Date },

    // Sequence used to generate human readable document numbers
    invoiceSequence: { type: Number, default: 0, min: 0 },

    status: {
      type: String,
      enum: ['active', 'suspended', 'closed'],
      default: 'active',
      index: true,
    },
    onboardingCompleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

businessSchema.index({ ownerId: 1, status: 1 });

/**
 * Generates the next invoice number for the business.
 * Uses an atomic $inc so concurrent invoice creation cannot reuse a number.
 */
businessSchema.statics.nextInvoiceNumber = async function nextInvoiceNumber(businessId) {
  const business = await this.findByIdAndUpdate(
    businessId,
    { $inc: { invoiceSequence: 1 } },
    { new: true, select: 'invoiceSequence' }
  );
  if (!business) return null;
  const year = new Date().getFullYear();
  return `INV-${year}-${String(business.invoiceSequence).padStart(5, '0')}`;
};

module.exports = mongoose.model('Business', businessSchema);
