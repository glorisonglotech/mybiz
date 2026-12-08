const mongoose = require("mongoose");

/**
 * A variation is a sellable variant of a product (size, colour, pack).
 * It keeps its own SKU, barcode, price and stock counter so POS stock
 * validation is exact per variant.
 */
const variationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    sku: { type: String, trim: true, uppercase: true },
    barcode: { type: String, trim: true, uppercase: true },
    price: { type: Number, min: 0 },
    stockQuantity: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { _id: true }
);

const productSchema = new mongoose.Schema(
  {
    businessId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    sku: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    // Unit barcode used by scanners and manual entry at the POS.
    barcode: {
      type: String,
      trim: true,
      uppercase: true,
    },
    category: {
      type: String,
      required: true,
    },
    stockQuantity: {
      type: Number,
      default: 0,
      min: 0,
    },
    reorderLevel: {
      type: Number,
      default: 5,
      min: 0,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    costPrice: {
      type: Number,
      default: 0,
      min: 0,
    },
    taxable: {
      type: Boolean,
      default: true,
    },
    trackInventory: {
      type: Boolean,
      default: true,
    },
    variations: { type: [variationSchema], default: [] },
    supplierName: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ["In Stock", "Low Stock", "Out of Stock"],
      default: "In Stock",
    },
    description: {
      type: String,
    },
    image: {
      type: String,
      default: "https://images.unsplash.com/photo-1560472354-b33ff0c44a43?w=400&h=300&fit=crop",
    },
    featured: {
      type: Boolean,
      default: false,
    },
    isNewArrival: {
      type: Boolean,
      default: false,
    },
    newArrivalUntil: {
      type: Date,
    },
    discountId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Discount',
    },
  },
  {
    timestamps: true,
  }
);

// SKUs only have to be unique inside a business, not across all tenants.
productSchema.index({ businessId: 1, sku: 1 }, { unique: true });
productSchema.index({ businessId: 1, category: 1 });
// Barcodes are optional, but when present they must be unique per tenant.
productSchema.index(
  { businessId: 1, barcode: 1 },
  { unique: true, partialFilterExpression: { barcode: { $type: 'string' } } }
);
// POS search hits names and SKUs by prefix inside one tenant.
productSchema.index({ businessId: 1, name: 1 });

module.exports = mongoose.model("Product", productSchema);
