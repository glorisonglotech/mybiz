const mongoose = require('mongoose');
const Product = require('../models/product');

/**
 * Authoritative order pricing.
 *
 * The browser is never trusted for money. Every order line is resolved against
 * the tenant's product catalogue and re-priced from the database. Only lines
 * without a catalogue match (custom items/services) keep their declared price,
 * and those still require a name and a numeric price.
 */

const VAT_RATE = 0.16;
const FREE_SHIPPING_THRESHOLD = 10000;
const SHIPPING_COSTS = { standard: 400, express: 800, pickup: 0, delivery: 0, shipping: 0 };
const MAX_LINE_QUANTITY = 1000;

// The dashboard checkout UI displays 16% VAT and the standard/express delivery
// fees; the public storefront UI displays free delivery and no VAT. Both
// profiles are computed here so the server and the screen always agree.
const PROFILES = {
  dashboard: { taxRate: VAT_RATE, chargeShipping: true },
  storefront: { taxRate: 0, chargeShipping: false },
};

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

const badRequest = (message) => {
  const error = new Error(message);
  error.status = 400;
  return error;
};

async function priceOrderItems(rawItems, ownerUserId, { profile = 'dashboard', businessId } = {}) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw badRequest('Order must contain at least one item');
  }

  const pricedItems = [];

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') {
      throw badRequest('Invalid order item');
    }

    const quantity = Math.floor(Number(raw.quantity));
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw badRequest('Order item quantity must be a positive number');
    }
    if (quantity > MAX_LINE_QUANTITY) {
      throw badRequest(`Quantity per item cannot exceed ${MAX_LINE_QUANTITY}`);
    }

    const rawProductId = raw.product?._id || raw.product || raw.productId;
    let product = null;

    if (rawProductId && mongoose.isValidObjectId(rawProductId)) {
      const scope = businessId && mongoose.isValidObjectId(businessId)
        ? { $or: [{ businessId }, { userId: ownerUserId }] }
        : { userId: ownerUserId };
      product = await Product.findOne({ _id: rawProductId, ...scope });
    }

    if (product) {
      const available = Number(product.stockQuantity) || 0;
      if (available < quantity) {
        throw badRequest(
          available <= 0
            ? `${product.name} is out of stock`
            : `Only ${available} of ${product.name} left in stock`
        );
      }

      pricedItems.push({
        product: product._id,
        productId: product._id,
        name: product.name,
        price: Number(product.price) || 0,
        quantity,
        image: product.image || null,
        sku: product.sku,
        currency: raw.currency || 'KES',
      });
    } else {
      const declaredPrice = Number(raw.price);
      if (!raw.name || !Number.isFinite(declaredPrice) || declaredPrice < 0) {
        throw badRequest('An order item is missing a valid product or a name and price');
      }

      pricedItems.push({
        product: raw.product || null,
        productId: rawProductId || null,
        name: String(raw.name),
        price: declaredPrice,
        quantity,
        image: raw.image || null,
        currency: raw.currency || 'KES',
      });
    }
  }

  const subtotal = round2(
    pricedItems.reduce((sum, item) => sum + item.price * item.quantity, 0)
  );

  return { items: pricedItems, subtotal, profile };
}

function computeTotals(subtotal, { profile = 'dashboard', deliveryMethod = 'standard' } = {}) {
  const rules = PROFILES[profile] || PROFILES.dashboard;
  const amount = round2(subtotal);

  const shippingCost = rules.chargeShipping
    ? amount >= FREE_SHIPPING_THRESHOLD
      ? 0
      : SHIPPING_COSTS[deliveryMethod] ?? SHIPPING_COSTS.standard
    : 0;

  const taxAmount = round2(amount * rules.taxRate);
  const total = round2(amount + shippingCost + taxAmount);

  return { subtotal: amount, shippingCost, taxAmount, total };
}

module.exports = {
  priceOrderItems,
  computeTotals,
  round2,
  VAT_RATE,
  FREE_SHIPPING_THRESHOLD,
  SHIPPING_COSTS,
  PROFILES,
};
