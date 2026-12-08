const mongoose = require('mongoose');

/**
 * Append-only stock movement ledger. Every POS sale, refund, void and manual
 * adjustment writes a row so inventory history is auditable and reports do
 * not have to infer movements from orders.
 */
const stockMovementSchema = new mongoose.Schema(
  {
    businessId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      required: true,
      index: true,
    },
    locationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Location', index: true },
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
      index: true,
    },
    productName: { type: String, trim: true },
    variationName: { type: String, trim: true },
    type: {
      type: String,
      enum: ['sale', 'refund', 'void', 'restock', 'adjustment', 'opening', 'sync'],
      required: true,
    },
    // Signed: negative for stock leaving, positive for stock arriving.
    quantity: { type: Number, required: true },
    previousQuantity: { type: Number },
    newQuantity: { type: Number },
    reference: { type: String, trim: true },
    saleId: { type: mongoose.Schema.Types.ObjectId, ref: 'PosSale' },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    note: { type: String, trim: true },
  },
  { timestamps: true }
);

stockMovementSchema.index({ businessId: 1, productId: 1, createdAt: -1 });
stockMovementSchema.index({ businessId: 1, locationId: 1, createdAt: -1 });
stockMovementSchema.index({ businessId: 1, saleId: 1 });

module.exports = mongoose.model('StockMovement', stockMovementSchema);
