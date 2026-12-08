const mongoose = require('mongoose');
const Product = require('../models/product');
const InventoryLevel = require('../models/inventoryLevel');
const StockMovement = require('../models/stockMovement');
const { httpError } = require('./posPricing');

/**
 * Atomic stock movements for the POS.
 *
 * Every decrement is a conditional update (`stockQuantity >= quantity`), so
 * two terminals selling the last unit cannot both succeed. A sale that fails
 * midway is rolled back before the error is returned. The branch counter is
 * enforced only where a branch stock row exists; the product counter is always
 * enforced, which keeps single-location businesses working without setup.
 */

async function recordMovement({
  businessId,
  locationId,
  item,
  type,
  quantity,
  previousQuantity,
  newQuantity,
  reference,
  saleId,
  userId,
  note,
}) {
  try {
    await StockMovement.create({
      businessId,
      locationId: locationId || undefined,
      productId: item.productId,
      productName: item.name,
      variationName: item.variationName,
      type,
      quantity,
      previousQuantity,
      newQuantity,
      reference,
      saleId,
      userId,
      note,
    });
  } catch (error) {
    // The stock change already happened; a ledger write failure must not make
    // the sale look unsuccessful.
    console.error('Could not record stock movement:', error.message);
  }
}

function emitStockAlerts(businessId, products) {
  if (!products || products.length === 0) return;
  try {
    const { getIO } = require('../config/socket');
    const io = getIO();
    products.forEach((product) => {
      const alertType = product.stockQuantity === 0
        ? 'out_of_stock'
        : product.stockQuantity <= product.reorderLevel
          ? 'low_stock'
          : null;
      if (!alertType) return;
      io.to(`business_${businessId}`).emit('stock_alert', {
        alertType,
        product: {
          id: product._id,
          name: product.name,
          sku: product.sku,
          stockQuantity: product.stockQuantity,
          reorderLevel: product.reorderLevel,
          status: product.status,
        },
        timestamp: new Date(),
      });
    });
  } catch (error) {
    // Socket.IO may not be initialised (tests, scripts); alerts are best effort.
  }
}

async function rollback(applied) {
  for (const record of [...applied].reverse()) {
    try {
      await Product.updateOne(
        { _id: record.productId, businessId: record.businessId },
        { $inc: { stockQuantity: record.productQuantity } }
      );
      if (record.variationId) {
        await Product.updateOne(
          { _id: record.productId, businessId: record.businessId, 'variations._id': record.variationId },
          { $inc: { 'variations.$.stockQuantity': record.variationQuantity } }
        );
      }
      if (record.levelId) {
        await InventoryLevel.updateOne(
          { _id: record.levelId, businessId: record.businessId },
          { $inc: { quantity: record.levelQuantity } }
        );
      }
    } catch (error) {
      console.error('Stock rollback failed:', error.message);
    }
  }
}

/**
 * Deducts stock for a sale. Throws a 409 with the offending item when stock
 * is insufficient, after restoring everything already deducted.
 */
async function deductForSale({ businessId, locationId, items, saleId, saleNumber, userId, allowNegative = false }) {
  const applied = [];
  const touchedProducts = [];
  const conflicts = [];

  try {
    for (const item of items) {
      if (!item.productId || item.trackInventory === false) continue;
      if (!mongoose.isValidObjectId(item.productId)) continue;

      const product = await Product.findOne({
        _id: item.productId,
        businessId,
      }).select('name sku stockQuantity reorderLevel trackInventory status variations');

      if (!product) {
        throw httpError(`Product ${item.name} is no longer available`, 409, 'PRODUCT_UNAVAILABLE');
      }
      if (product.trackInventory === false) continue;

      const quantity = Number(item.quantity);

      if (!allowNegative && Number(product.stockQuantity || 0) < quantity) {
        conflicts.push({
          productId: item.productId,
          name: product.name,
          available: Number(product.stockQuantity || 0),
          requested: quantity,
        });
        throw httpError(
          `${product.name}: only ${product.stockQuantity || 0} left in stock`,
          409,
          'INSUFFICIENT_STOCK'
        );
      }

      const productGuard = allowNegative ? {} : { stockQuantity: { $gte: quantity } };
      const updated = await Product.findOneAndUpdate(
        { _id: product._id, businessId, ...productGuard },
        { $inc: { stockQuantity: -quantity } },
        { new: true }
      );

      if (!updated) {
        conflicts.push({
          productId: item.productId,
          name: product.name,
          available: Number(product.stockQuantity || 0),
          requested: quantity,
        });
        throw httpError(
          `${product.name}: only ${product.stockQuantity || 0} left in stock`,
          409,
          'INSUFFICIENT_STOCK'
        );
      }

      const record = {
        businessId,
        productId: product._id,
        productQuantity: quantity,
        variationId: item.variationId,
        variationQuantity: 0,
        levelId: null,
        levelQuantity: 0,
      };
      // Register the product decrement before touching the variation or branch
      // counter. If either later step fails, rollback must restore this line.
      applied.push(record);

      if (item.variationId) {
        const variation = await Product.findOneAndUpdate(
          {
            _id: product._id,
            businessId,
            'variations._id': item.variationId,
            ...(allowNegative ? {} : { 'variations.stockQuantity': { $gte: quantity } }),
          },
          { $inc: { 'variations.$.stockQuantity': -quantity } },
          { new: true }
        );

        if (!variation) {
          throw httpError(
            `${product.name} (${item.variationName || 'variant'}): not enough stock`,
            409,
            'INSUFFICIENT_STOCK'
          );
        }
        record.variationQuantity = quantity;
      }

      if (locationId) {
        const level = await InventoryLevel.findOne({ businessId, locationId, productId: product._id });
        if (level) {
          const levelGuard = allowNegative ? {} : { quantity: { $gte: quantity } };
          const updatedLevel = await InventoryLevel.findOneAndUpdate(
            { _id: level._id, ...levelGuard },
            { $inc: { quantity: -quantity } },
            { new: true }
          );
          if (!updatedLevel) {
            throw httpError(
              `${product.name}: not enough stock at this branch`,
              409,
              'INSUFFICIENT_BRANCH_STOCK'
            );
          }
          record.levelId = level._id;
          record.levelQuantity = quantity;
        }
      }

      touchedProducts.push(updated);

      await recordMovement({
        businessId,
        locationId,
        item,
        type: 'sale',
        quantity: -quantity,
        previousQuantity: Number(product.stockQuantity || 0),
        newQuantity: Number(updated.stockQuantity || 0),
        reference: saleNumber,
        saleId,
        userId,
      });
    }

    if (touchedProducts.length > 0) emitStockAlerts(businessId, touchedProducts);
    return { ok: true, items: touchedProducts };
  } catch (error) {
    await rollback(applied);
    if (conflicts.length > 0) error.conflicts = conflicts;
    throw error;
  }
}

/**
 * Returns stock for a void or refund. Idempotency is the caller's
 * responsibility (sale.stockRestored / refunds are unique rows).
 */
async function restoreForSale({
  businessId,
  locationId,
  items,
  saleId,
  saleNumber,
  userId,
  type = 'refund',
  note,
}) {
  const restored = [];
  for (const item of items) {
    if (!item.productId || item.trackInventory === false) continue;
    if (!mongoose.isValidObjectId(item.productId)) continue;

    const quantity = Math.abs(Number(item.quantity));
    if (!quantity) continue;

    const product = await Product.findOneAndUpdate(
      { _id: item.productId, businessId },
      { $inc: { stockQuantity: quantity } },
      { new: true }
    );
    if (!product) continue;

    if (item.variationId) {
      await Product.updateOne(
        { _id: item.productId, businessId, 'variations._id': item.variationId },
        { $inc: { 'variations.$.stockQuantity': quantity } }
      );
    }

    if (locationId) {
      await InventoryLevel.updateOne(
        { businessId, locationId, productId: item.productId },
        { $inc: { quantity } }
      );
    }

    restored.push({
      ...item,
      quantity,
      previousQuantity: Number(product.stockQuantity || 0) - quantity,
      newQuantity: Number(product.stockQuantity || 0),
    });

    await recordMovement({
      businessId,
      locationId,
      item,
      type,
      quantity,
      previousQuantity: Number(product.stockQuantity || 0) - quantity,
      newQuantity: Number(product.stockQuantity || 0),
      reference: saleNumber,
      saleId,
      userId,
      note,
    });
  }
  return restored;
}

/** Sets an absolute branch stock level and adjusts the product aggregate. */
async function setBranchLevel({ businessId, locationId, productId, quantity, userId, note }) {
  const product = await Product.findOne({ _id: productId, businessId });
  if (!product) throw httpError('Product not found', 404, 'PRODUCT_NOT_FOUND');

  const target = Number(quantity);
  if (!Number.isFinite(target) || target < 0) throw httpError('Quantity must be zero or more');

  const existing = await InventoryLevel.findOne({ businessId, locationId, productId });
  const previousLevel = existing ? Number(existing.quantity) : 0;
  const delta = target - previousLevel;
  if (delta === 0) {
    if (!existing) {
      await InventoryLevel.create({ businessId, locationId, productId, quantity: target });
    }
    return { level: existing || { quantity: target }, delta: 0 };
  }

  if (delta > 0 && Number(product.stockQuantity || 0) + delta < 0) {
    throw httpError('This adjustment would put product stock below zero', 409);
  }

  const updatedProduct = await Product.findOneAndUpdate(
    { _id: productId, businessId },
    { $inc: { stockQuantity: delta } },
    { new: true }
  );
  if (!updatedProduct) throw httpError('Product not found', 404, 'PRODUCT_NOT_FOUND');

  const level = await InventoryLevel.findOneAndUpdate(
    { businessId, locationId, productId },
    { $set: { quantity: target }, $setOnInsert: { businessId, locationId, productId } },
    { new: true, upsert: true, runValidators: true }
  );

  await recordMovement({
    businessId,
    locationId,
    item: { productId, name: product.name },
    type: existing ? 'adjustment' : 'opening',
    quantity: delta,
    previousQuantity: previousLevel,
    newQuantity: target,
    reference: `LEVEL-${locationId}`,
    userId,
    note: note || 'Branch stock set',
  });

  emitStockAlerts(businessId, [updatedProduct]);
  return { level, delta, product: updatedProduct };
}

module.exports = {
  deductForSale,
  restoreForSale,
  setBranchLevel,
  recordMovement,
  emitStockAlerts,
};
