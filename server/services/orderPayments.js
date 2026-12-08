const Order = require('../models/order');
const User = require('../models/user');
const { recordLedgerEntry } = require('./financialLedger');
const { ensureBusinessForUser } = require('./tenancy');
const { updateStockAfterOrder } = require('../controllers/inventoryController');
const { createNotification } = require('./notifications');

/**
 * Marks an order as paid exactly once and performs every downstream effect:
 * ledger entry, inventory decrement, socket event and notification.
 *
 * Callbacks and provider captures can be retried, so this function is
 * idempotent on the order's payment status.
 */
async function completeOrderPayment(orderOrId, { provider, reference, amount, raw } = {}) {
  const order =
    typeof orderOrId === 'string' ? await Order.findById(orderOrId) : orderOrId;

  if (!order) {
    const error = new Error('Order not found');
    error.status = 404;
    throw error;
  }

  if (order.paymentStatus === 'Paid') {
    return { order, alreadyProcessed: true };
  }

  if (amount !== undefined && amount !== null) {
    const expected = Number(order.total) || 0;
    if (Math.abs(Number(amount) - expected) > 1) {
      const error = new Error('Payment amount does not match the order total');
      error.status = 400;
      throw error;
    }
  }

  order.paymentStatus = 'Paid';
  order.paymentProvider = provider || order.paymentProvider || 'unknown';
  order.paymentReference = reference || order.paymentReference;
  order.paidAt = new Date();
  if (['Pending', 'Submitted', 'Draft'].includes(order.status)) {
    order.status = 'Processing';
  }
  if (raw) {
    order.paymentMeta = { ...(order.paymentMeta || {}), providerResponse: raw };
  }

  await order.save();

  const owner = await User.findById(order.userId).select(
    'name email businessId businessName'
  );

  let businessId = order.businessId;
  if (!businessId && owner) {
    try {
      const business = await ensureBusinessForUser(owner);
      businessId = business._id;
      order.businessId = businessId;
      await order.save();
    } catch (error) {
      console.error('Could not resolve business for paid order:', error.message);
    }
  }

  if (businessId) {
    try {
      await recordLedgerEntry({
        businessId,
        userId: order.userId,
        type: 'income',
        amount: order.total,
        description: `Order ${order.orderId} payment`,
        category: 'sales',
        reference: `order:${order._id}`,
        notes: `${provider || 'payment'} ${reference || ''}`.trim(),
      });
    } catch (error) {
      console.error('Could not record order payment in the ledger:', error.message);
    }
  }

  try {
    await updateStockAfterOrder(order._id);
  } catch (error) {
    console.error('Could not update stock for paid order:', error.message);
  }

  try {
    const { getIO } = require('../config/socket');
    const io = getIO();
    io.to(`user_${order.userId}`).emit('order_status_updated', {
      orderId: order._id,
      orderNumber: order.orderId,
      status: order.status,
      paymentStatus: order.paymentStatus,
    });
    io.to(`user_${order.userId}`).emit('payment_completed', {
      orderId: order._id,
      orderNumber: order.orderId,
      amount: order.total,
      provider: order.paymentProvider,
      reference: order.paymentReference,
    });
  } catch (socketError) {
    // Sockets are best-effort.
  }

  if (owner) {
    await createNotification({
      userId: owner._id,
      businessId,
      type: 'payment',
      category: 'Payments',
      title: `Payment received for ${order.orderId}`,
      message: `KES ${Number(order.total).toLocaleString()} was confirmed via ${provider || 'payment'}.`,
      link: '/dashboard/ecommerce',
      data: { orderId: String(order._id), orderNumber: order.orderId },
    });
  }

  return { order, alreadyProcessed: false };
}

async function markOrderPaymentFailed(order, reason) {
  if (!order || order.paymentStatus === 'Paid') return order;
  order.paymentStatus = 'Failed';
  order.paymentMeta = { ...(order.paymentMeta || {}), failureReason: reason };
  await order.save();
  return order;
}

module.exports = { completeOrderPayment, markOrderPaymentFailed };
