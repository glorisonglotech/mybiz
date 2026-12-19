const mongoose = require('mongoose');

/**
 * Business is the tenant root of MyBiz.
 *
 * Every business document (customers, products, invoices, expenses,
 * transactions, orders, POS sales...) belongs to exactly one Business via
 * `businessId`. Authorization is always resolved from the authenticated
 * user's membership, never from a client supplied id.
 */
const posSettingsSchema = new mongoose.Schema(
  {
    enabled: { type: Boolean, default: true },
    requireOpenSession: { type: Boolean, default: false },
    taxInclusive: { type: Boolean, default: true },
    allowPriceOverride: { type: Boolean, default: false },
    receiptHeader: { type: String, trim: true, maxlength: 200, default: '' },
    receiptFooter: {
      type: String,
      trim: true,
      maxlength: 300,
      default: 'Thank you for shopping with us.',
    },
    showLogoOnReceipt: { type: Boolean, default: true },
    lowStockAlerts: { type: Boolean, default: true },
    autoCreateOrder: { type: Boolean, default: true },
    defaultRegisterId: { type: mongoose.Schema.Types.ObjectId, ref: 'PosRegister' },
  },
  { _id: false }
);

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
    // Tenant subdomain, e.g. "acme" => acme.mybiz.com. Unique across the
    // platform and generated at registration with collision handling.
    subdomain: {
      type: String,
      trim: true,
      lowercase: true,
      unique: true,
      sparse: true,
      match: [
        /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/,
        'Subdomains may only contain lowercase letters, numbers and hyphens',
      ],
    },
    // Future custom domains, e.g. pos.acme.co.ke
    customDomains: [{ type: String, trim: true, lowercase: true }],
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
      enum: ['free', 'trial', 'starter', 'pro', 'professional', 'business', 'enterprise'],
      default: 'trial',
    },
    // Platform-managed entitlement expiry. `subscriptionEndsAt` predates this
    // field and is kept for backwards compatibility.
    subscriptionExpiresAt: { type: Date },
    planStatus: {
      type: String,
      enum: ['trialing', 'active', 'past_due', 'canceled', 'suspended'],
      default: 'trialing',
    },
    trialEndsAt: { type: Date },
    subscriptionEndsAt: { type: Date },

    // Sequence used to generate human readable document numbers
    invoiceSequence: { type: Number, default: 0, min: 0 },
    posSequence: { type: Number, default: 0, min: 0 },
    posReceiptSequence: { type: Number, default: 0, min: 0 },

    // POS configuration lives with the tenant so it follows the business to
    // every branch and every device.
    posSettings: { type: posSettingsSchema, default: () => ({}) },

    status: {
      type: String,
      enum: ['active', 'suspended', 'trial', 'closed'],
      default: 'active',
      index: true,
    },
    // Per-tenant feature entitlements managed by the platform admin.
    features: {
      pos: { type: Boolean, default: true },
      storefront: { type: Boolean, default: true },
      appointments: { type: Boolean, default: true },
      multiLocation: { type: Boolean, default: true },
      aiInsights: { type: Boolean, default: true },
    },
    onboardingCompleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

businessSchema.index({ ownerId: 1, status: 1 });
businessSchema.index({ customDomains: 1 });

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

/** Atomic per-tenant POS sale number. */
businessSchema.statics.nextPosNumber = async function nextPosNumber(businessId) {
  const business = await this.findByIdAndUpdate(
    businessId,
    { $inc: { posSequence: 1 } },
    { new: true, select: 'posSequence' }
  );
  if (!business) return null;
  const year = new Date().getFullYear();
  return `POS-${year}-${String(business.posSequence).padStart(5, '0')}`;
};

/** Atomic per-tenant receipt number, kept separate from the sale number. */
businessSchema.statics.nextReceiptNumber = async function nextReceiptNumber(businessId) {
  const business = await this.findByIdAndUpdate(
    businessId,
    { $inc: { posReceiptSequence: 1 } },
    { new: true, select: 'posReceiptSequence' }
  );
  if (!business) return null;
  const year = new Date().getFullYear();
  return `RCPT-${year}-${String(business.posReceiptSequence).padStart(5, '0')}`;
};

module.exports = mongoose.model('Business', businessSchema);
