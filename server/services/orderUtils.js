const crypto = require('crypto');
const Order = require('../models/order');

const STATUS_ALIASES = {
  pending: 'Pending',
  draft: 'Draft',
  submitted: 'Submitted',
  under_review: 'Under_Review',
  'under-review': 'Under_Review',
  approved: 'Approved',
  rejected: 'Rejected',
  processing: 'Processing',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  canceled: 'Cancelled',
  returned: 'Returned',
  // "Paid" is a payment state, not a lifecycle state.
  paid: 'Pending',
};

const PAYMENT_STATUSES = ['Pending', 'Paid', 'Failed', 'Refunded', 'Partial', 'Unpaid'];

function normalizeStatus(status) {
  if (!status) return 'Pending';
  const key = String(status).trim().toLowerCase();
  return STATUS_ALIASES[key] || 'Pending';
}

function normalizePaymentStatus(status) {
  if (!status) return 'Pending';
  const key = String(status).trim().toLowerCase();
  const match = PAYMENT_STATUSES.find((value) => value.toLowerCase() === key);
  return match || 'Pending';
}

function normalizeCustomer(customer) {
  if (!customer || typeof customer !== 'object') return {};
  const name =
    customer.name ||
    [customer.firstName, customer.lastName].filter(Boolean).join(' ').trim() ||
    undefined;

  return {
    name,
    email: customer.email || undefined,
    phone: customer.phone || undefined,
    address:
      customer.address ||
      customer.streetAddress ||
      customer.shippingAddress?.address ||
      undefined,
  };
}

const DELIVERY_METHODS = ['pickup', 'delivery', 'shipping'];

function normalizeDelivery(input = {}) {
  if (!input || typeof input !== 'object') return {};

  const requested = String(input.method || input.deliveryMethod || 'delivery').toLowerCase();
  const method = DELIVERY_METHODS.includes(requested) ? requested : 'delivery';

  return {
    method,
    address: input.address || input.streetAddress || undefined,
    city: input.city || undefined,
    state: input.state || undefined,
    zipCode: input.zipCode || input.postalCode || undefined,
    country: input.country || undefined,
    contactPerson: input.contactPerson || input.name || undefined,
    contactPhone: input.contactPhone || input.phone || undefined,
    deliveryDate: input.deliveryDate ? new Date(input.deliveryDate) : undefined,
    specialInstructions: input.specialInstructions || undefined,
  };
}

/** Generates a collision-free, human readable order id. */
async function generateOrderId() {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = `ORD-${Date.now().toString(36).toUpperCase()}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    const exists = await Order.exists({ orderId: candidate });
    if (!exists) return candidate;
  }

  throw new Error('Could not generate a unique order id');
}

module.exports = {
  normalizeStatus,
  normalizePaymentStatus,
  normalizeCustomer,
  normalizeDelivery,
  generateOrderId,
  STATUS_ALIASES,
};
