const mongoose = require('mongoose');

/**
 * Per-branch stock for a product. A row is created when a business starts
 * tracking a product's stock at a location; until then the product-level
 * `stockQuantity` remains the single source of truth. POS sales decrement
 * both counters atomically.
 */
const inventoryLevelSchema = new mongoose.Schema(
  {
    businessId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      required: true,
      index: true,
    },
    locationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Location',
      required: true,
      index: true,
    },
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
      index: true,
    },
    quantity: { type: Number, default: 0, min: 0 },
    reorderLevel: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

inventoryLevelSchema.index(
  { businessId: 1, locationId: 1, productId: 1 },
  { unique: true }
);
inventoryLevelSchema.index({ businessId: 1, productId: 1 });

module.exports = mongoose.model('InventoryLevel', inventoryLevelSchema);
