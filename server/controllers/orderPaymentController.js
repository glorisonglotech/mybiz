const mongoose = require('mongoose');
const Order = require('../models/order');
const User = require('../models/user');
const {
  isMpesaConfigured,
  mpesaMissingKeys,
  initiateMpesaStkPush,
  queryMpesaStatus,
  isValidKenyanPhone,
  isPayPalConfigured,
  createPayPalOrder,
  capturePayPalOrder,
} = require('../services/paymentProviders');
const { completeOrderPayment } = require('../services/orderPayments');

const httpError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

async function findOwnerByInviteCode(inviteCode) {
  if (!inviteCode) return null;
  return User.findOne({ inviteCode: String(inviteCode) }).select('_id name email');
}

/**
 * Resolves an order and proves the caller is allowed to pay for it.
 * Authorised callers are either the owning business (authenticated) or a guest
 * who presents the store invite code the order was placed under.
 */
async function resolveOrder(req) {
  const rawId = req.params.orderId || req.params.id;
  if (!rawId) throw httpError(400, 'Order id is required');

  const query = mongoose.isValidObjectId(rawId)
    ? { _id: rawId }
    : { orderId: String(rawId).toUpperCase() };

  const order = await Order.findOne(query);
  if (!order) throw httpError(404, 'Order not found');

  if (req.user) {
    if (order.businessId && req.businessId && String(order.businessId) === String(req.businessId)) {
      return order;
    }
    if (String(order.userId) === String(req.user._id)) return order;
  }

  const inviteCode =
    req.body?.inviteCode || req.query?.inviteCode || req.headers['x-invite-code'];

  if (inviteCode) {
    const owner = await findOwnerByInviteCode(inviteCode);
    if (owner && String(order.userId) === String(owner._id)) return order;
  }

  throw httpError(403, 'You are not allowed to pay for this order');
}

const sendError = (res, error) => {
  const status = error.status || 500;
  if (status >= 500) console.error('Order payment error:', error.message);
  res.status(status).json({ success: false, message: error.message });
};

// POST /orders/:orderId/pay/mpesa
exports.initiateMpesaPayment = async (req, res) => {
  try {
    const order = await resolveOrder(req);

    if (order.paymentStatus === 'Paid') {
      return res.status(400).json({ success: false, message: 'This order is already paid' });
    }

    if (!isPayableStatus(order)) {
      return res.status(400).json({
        success: false,
        message: `Order ${order.orderId} cannot be paid in its current state`,
      });
    }

    const phone = req.body?.phoneNumber || req.body?.phone;
    if (!phone || !isValidKenyanPhone(phone)) {
      return res
        .status(400)
        .json({ success: false, message: 'Enter a valid Safaricom phone number, e.g. 0712345678' });
    }

    if (!isMpesaConfigured()) {
      return res.status(503).json({
        success: false,
        message: `M-Pesa is not configured on this server. Missing: ${mpesaMissingKeys().join(', ')}`,
      });
    }

    const stk = await initiateMpesaStkPush({
      phone,
      amount: order.total,
      accountReference: order.orderId,
      description: `Order ${order.orderId}`,
    });

    order.paymentProvider = 'mpesa';
    order.paymentMethod = 'mpesa';
    order.paymentRequestId = stk.checkoutRequestId;
    order.paymentPhone = stk.phone;
    order.paymentMeta = {
      ...(order.paymentMeta || {}),
      merchantRequestId: stk.merchantRequestId,
      requestedAmount: order.total,
    };
    await order.save();

    res.json({
      success: true,
      provider: 'mpesa',
      orderId: order._id,
      orderNumber: order.orderId,
      checkoutRequestId: stk.checkoutRequestId,
      amount: order.total,
      message: stk.customerMessage || 'Check your phone for the M-Pesa prompt',
    });
  } catch (error) {
    sendError(res, error);
  }
};

// GET /orders/:orderId/payment-status
exports.getPaymentStatus = async (req, res) => {
  try {
    const order = await resolveOrder(req);

    // If M-Pesa is configured and the order is still pending, ask Safaricom
    // directly so confirmation does not depend on the callback being reachable.
    if (
      order.paymentStatus === 'Pending' &&
      order.paymentProvider === 'mpesa' &&
      order.paymentRequestId &&
      isMpesaConfigured()
    ) {
      try {
        const result = await queryMpesaStatus(order.paymentRequestId);
        const resultCode = String(result?.ResultCode);
        if (resultCode === '0') {
          await completeOrderPayment(order, {
            provider: 'mpesa',
            reference: result?.MpesaReceiptNumber || order.paymentRequestId,
            amount: Number(result?.Amount) || undefined,
            raw: result,
          });
        } else if (resultCode && resultCode !== '1032' && resultCode !== '1037') {
          order.paymentStatus = 'Failed';
          order.paymentMeta = {
            ...(order.paymentMeta || {}),
            failureReason: result?.ResultDesc || `ResultCode ${resultCode}`,
          };
          await order.save();
        }
      } catch (providerError) {
        // Pending is a valid answer while the customer completes the prompt.
        console.warn('M-Pesa status check failed:', providerError.message);
      }
    }

    res.json({
      success: true,
      orderId: order._id,
      orderNumber: order.orderId,
      status: order.paymentStatus,
      paid: order.paymentStatus === 'Paid',
      total: order.total,
      provider: order.paymentProvider || order.paymentMethod || null,
      reference: order.paymentReference || null,
    });
  } catch (error) {
    sendError(res, error);
  }
};

// POST /orders/:orderId/pay/cash
exports.selectCashOnDelivery = async (req, res) => {
  try {
    const order = await resolveOrder(req);

    if (order.paymentStatus === 'Paid') {
      return res.status(400).json({ success: false, message: 'This order is already paid' });
    }

    order.paymentMethod = 'cash';
    order.paymentProvider = 'cash';
    order.paymentStatus = 'Pending';
    if (['Pending', 'Draft'].includes(order.status)) order.status = 'Submitted';
    await order.save();

    res.json({
      success: true,
      orderId: order._id,
      orderNumber: order.orderId,
      status: order.status,
      paymentStatus: order.paymentStatus,
      total: order.total,
    });
  } catch (error) {
    sendError(res, error);
  }
};

// POST /orders/:orderId/pay/paypal/create
exports.createPayPalPayment = async (req, res) => {
  try {
    const order = await resolveOrder(req);

    if (order.paymentStatus === 'Paid') {
      return res.status(400).json({ success: false, message: 'This order is already paid' });
    }
    if (!isPayableStatus(order)) {
      return res.status(400).json({
        success: false,
        message: `Order ${order.orderId} cannot be paid in its current state`,
      });
    }
    if (!isPayPalConfigured()) {
      return res.status(503).json({
        success: false,
        message:
          'PayPal is not configured on this server. Add PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET.',
      });
    }

    const created = await createPayPalOrder({ order });

    order.paymentProvider = 'paypal';
    order.paymentMethod = 'paypal';
    order.paymentRequestId = created.paypalOrderId;
    order.paymentMeta = {
      ...(order.paymentMeta || {}),
      expectedAmount: created.amount,
      currency: created.currency,
    };
    await order.save();

    res.json({
      success: true,
      orderID: created.paypalOrderId,
      provider: 'paypal',
      amount: created.amount,
      currency: created.currency,
    });
  } catch (error) {
    sendError(res, error);
  }
};

// POST /orders/:orderId/pay/paypal/capture
exports.capturePayPalPayment = async (req, res) => {
  try {
    const order = await resolveOrder(req);
    const paypalOrderId = req.body?.paypalOrderId || req.body?.orderID;

    if (!paypalOrderId) {
      return res.status(400).json({ success: false, message: 'PayPal order id is required' });
    }
    if (order.paymentStatus === 'Paid') {
      return res.json({
        success: true,
        alreadyProcessed: true,
        transactionId: order.paymentReference,
      });
    }
    if (order.paymentRequestId && order.paymentRequestId !== paypalOrderId) {
      return res
        .status(400)
        .json({ success: false, message: 'PayPal order does not belong to this order' });
    }

    const capture = await capturePayPalOrder(paypalOrderId);

    if (capture.status !== 'COMPLETED') {
      return res
        .status(400)
        .json({ success: false, message: `PayPal payment is ${capture.status || 'not completed'}` });
    }

    const expectedAmount = Number(order.paymentMeta?.expectedAmount);
    if (
      Number.isFinite(expectedAmount) &&
      Number.isFinite(capture.amount) &&
      Math.abs(capture.amount - expectedAmount) > 0.02
    ) {
      return res
        .status(400)
        .json({ success: false, message: 'Captured amount does not match the order' });
    }

    await completeOrderPayment(order, {
      provider: 'paypal',
      reference: capture.captureId || paypalOrderId,
      raw: capture.raw,
    });

    res.json({
      success: true,
      transactionId: capture.captureId || paypalOrderId,
      orderNumber: order.orderId,
      status: 'Paid',
    });
  } catch (error) {
    sendError(res, error);
  }
};

function isPayableStatus(order) {
  return ['Pending', 'Draft', 'Submitted', 'Under_Review', 'Approved', 'Processing'].includes(
    order.status
  ) || !order.status;
}
