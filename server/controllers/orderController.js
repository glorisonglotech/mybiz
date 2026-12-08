const Order = require("../models/order");
const asyncHandler = require("../middlewares/asyncHandler");
const Transaction = require("../models/transaction");
const { updateStockAfterOrder } = require("./inventoryController");
const { priceOrderItems, computeTotals } = require('../services/orderPricing');
const {
  normalizeStatus,
  normalizePaymentStatus,
  normalizeCustomer,
  normalizeDelivery,
  generateOrderId,
} = require('../services/orderUtils');
const { completeOrderPayment } = require('../services/orderPayments');
const Customer = require('../models/customer');
const { createNotification } = require('../services/notifications');

// Storefront orders carry the customer's email, not their id, so resolve the
// registered customer and push a persisted notification to their storefront bell.
async function notifyCustomerOfOrderChange(order) {
  const email = order?.customer?.email;
  if (!email) return;

  try {
    const customer = await Customer.findOne({
      email,
      invitedBy: order.userId,
    }).select('_id');

    if (!customer) return;

    await createNotification({
      userId: customer._id,
      businessId: order.businessId,
      type: 'order',
      category: 'Orders',
      title: `Order ${order.orderId} update`,
      message: `Your order is now ${order.status}.`,
      data: {
        orderId: String(order._id),
        orderNumber: order.orderId,
        status: order.status,
      },
    });
  } catch (error) {
    console.error('Could not notify customer about order change:', error.message);
  }
}

// Create transaction from order
const createTransactionFromOrder = async (orderId, userId) => {
  try {
    const order = await Order.findById(orderId);
    if (!order) return;

    const { recordLedgerEntry } = require('../services/financialLedger');
    const result = await recordLedgerEntry({
      businessId: order.businessId,
      userId,
      type: 'income',
      amount: order.total,
      description: `Order payment from ${order.customer?.name || 'customer'}`,
      category: 'sales',
      reference: `order:${orderId}`,
      notes: `Order ${order.orderId}`,
    });
    return result.transaction;
  } catch (error) {
    console.error('Error creating transaction from order:', error.message);
  }
};

// Create a new order
exports.createOrder = asyncHandler(async (req, res) => {
  try {
    console.log('Creating order with data:', req.body);
    console.log('User ID:', req.user?.id);

    if (!req.user || !req.user.id) {
      return res.status(401).json({ error: 'User not authenticated' });
    }

    const userId = req.user.id;
    const {
      items: rawItems,
      customer: rawCustomer,
      deliveryInfo: rawDelivery,
      shippingAddress,
      orderType,
      priority,
      notes,
      attachments,
      paymentMethod,
    } = req.body;

    // Prices and totals are computed here from the catalogue, never from the client.
    const priced = await priceOrderItems(rawItems, userId, { profile: 'dashboard', businessId: req.businessId });
    const deliveryInfo = normalizeDelivery(rawDelivery || shippingAddress || {});
    const totals = computeTotals(priced.subtotal, {
      profile: 'dashboard',
      deliveryMethod: req.body.deliveryMethod || deliveryInfo.method,
    });
    const orderId = await generateOrderId();

    const order = new Order({
      userId,
      businessId: req.businessId,
      orderId,
      customer: normalizeCustomer(rawCustomer),
      items: priced.items,
      deliveryInfo,
      orderType: ['standard', 'bulk', 'custom', 'urgent', 'recurring'].includes(orderType)
        ? orderType
        : 'standard',
      priority: ['low', 'medium', 'high', 'urgent'].includes(priority) ? priority : 'medium',
      subtotal: totals.subtotal,
      taxAmount: totals.taxAmount,
      shippingCost: totals.shippingCost,
      total: totals.total,
      status: 'Pending',
      paymentStatus: 'Pending',
      paymentMethod:
        typeof paymentMethod === 'string' ? paymentMethod : paymentMethod?.method || undefined,
      notes,
      attachments,
    });

    await order.save();

    // Audit trail. Must never break a customer-facing write.
    try {
      const { activityLogger } = require('../services/activityLogger');
      activityLogger
        .logActivity(
          {
            userId,
            action: 'order_created',
            category: 'orders',
            description: `Order ${order.orderId} created`,
            entityType: 'order',
            entityId: order._id,
            metadata: { businessId: req.businessId ? String(req.businessId) : undefined, total: order.total },
          },
          req
        )
        .catch(() => {});
    } catch (auditError) {
      console.error('Could not queue order audit log:', auditError.message);
    }

    // If order status is Paid, create a transaction and update stock
    if (order.status === 'Paid' || order.paymentStatus === 'Paid') {
      console.log('Creating transaction for paid order:', order._id);
      await createTransactionFromOrder(order._id, userId);
      
      // Update inventory stock
      const stockUpdateResult = await updateStockAfterOrder(order._id);
      if (stockUpdateResult.success) {
        if (process.env.NODE_ENV === 'development') {
          console.log('✅ Inventory updated:', stockUpdateResult.updates?.length || 0, 'products affected');
          if (stockUpdateResult.alerts?.length > 0) {
            console.log('⚠️  Stock alerts:', stockUpdateResult.alerts.map(a => `${a.type}: ${a.product.name}`).join(', '));
          }
        }
      } else {
        console.error('❌ Stock update failed:', stockUpdateResult.error);
      }
    }

    res.status(201).json(order);
  } catch (error) {
    console.error('Error creating order:', error);
    console.error('Error stack:', error.stack);

    // Handle specific validation errors
    if (error.name === 'ValidationError') {
      const validationErrors = Object.values(error.errors).map(err => err.message);
      return res.status(400).json({
        error: 'Validation failed',
        details: validationErrors
      });
    }

    // Handle duplicate key errors
    if (error.code === 11000) {
      return res.status(400).json({
        error: 'Order ID already exists'
      });
    }

    res.status(400).json({ error: error.message });
  }
});

// Get all orders for the logged-in user
exports.getAllOrders = async (req, res) => {
  try {
    const orders = await Order.find({ businessId: req.businessId })
      .populate("userId")
      .populate("items.product");
    res.json(orders);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Get a single order by ID for the logged-in user
exports.getOrderById = async (req, res) => {
  try {
    const userId = req.user.id; 
    const order = await Order.findOne({
      _id: req.params.id,
      businessId: req.businessId
    })
      .populate("userId")
      .populate("items.product");
    
    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }
    res.json(order);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};


// Update an order for the logged-in user
exports.updateOrder = async (req, res) => {
  try {
    const userId = req.user.id;

    // Get the old order to check status changes
    const oldOrder = await Order.findOne({ _id: req.params.id, businessId: req.businessId });
    if (!oldOrder) {
      return res.status(404).json({ error: "Order not found or not authorized to edit" });
    }

    const { businessId, userId: ignoredOwner, status, paymentStatus, ...orderUpdates } = req.body;

    if (status) {
      if (String(status).toLowerCase() === 'paid') orderUpdates.paymentStatus = 'Paid';
      else orderUpdates.status = normalizeStatus(status);
    }
    if (paymentStatus) orderUpdates.paymentStatus = normalizePaymentStatus(paymentStatus);

    const order = await Order.findOneAndUpdate(
      { _id: req.params.id, businessId: req.businessId },
      orderUpdates,
      { new: true, runValidators: true }
    )
      .populate("userId")
      .populate("items.product");

    if (!order) {
      return res.status(404).json({ error: "Order not found or not authorized to edit" });
    }

    // If payment status changed to Paid, create a transaction and update stock
    const wasNotPaid = oldOrder.status !== 'Paid' && oldOrder.paymentStatus !== 'Paid';
    const isNowPaid = order.status === 'Paid' || order.paymentStatus === 'Paid';

    if (status || paymentStatus) {
      await notifyCustomerOfOrderChange(order);
    }

    if (wasNotPaid && isNowPaid) {
      console.log('Order payment status changed to paid, creating transaction:', order._id);
      await createTransactionFromOrder(order._id, userId);
      
      // Update inventory stock
      const stockUpdateResult = await updateStockAfterOrder(order._id);
      if (stockUpdateResult.success) {
        if (process.env.NODE_ENV === 'development') {
          console.log('✅ Inventory updated for order status change:', stockUpdateResult.updates?.length || 0, 'products');
        }
      } else {
        console.error('❌ Stock update failed:', stockUpdateResult.error);
      }
    }

    res.json(order);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};


// Update an order's lifecycle or payment status
exports.updateOrderStatus = asyncHandler(async (req, res) => {
  try {
    const order = await Order.findOne({ _id: req.params.id, businessId: req.businessId });
    if (!order) return res.status(404).json({ error: 'Order not found' });

    const { status, paymentStatus } = req.body || {};
    if (!status && !paymentStatus) {
      return res.status(400).json({ error: 'status or paymentStatus is required' });
    }

    if (status) {
      if (String(status).toLowerCase() === 'paid') {
        if (order.paymentStatus !== 'Paid') {
          const result = await completeOrderPayment(order, { provider: 'manual' });
          await notifyCustomerOfOrderChange(result.order);
          return res.json(result.order);
        }
      } else {
        order.status = normalizeStatus(status);
      }
    }

    if (paymentStatus) {
      const normalizedPayment = normalizePaymentStatus(paymentStatus);
      if (normalizedPayment === 'Paid') {
        // completeOrderPayment performs the Paid transition itself; setting it
        // here first would trip its idempotency guard and skip ledger/stock.
        const result = await completeOrderPayment(order, { provider: 'manual' });
        await notifyCustomerOfOrderChange(result.order);
        return res.json(result.order);
      }
      order.paymentStatus = normalizedPayment;
    }

    await order.save();
    await notifyCustomerOfOrderChange(order);
    res.json(order);
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

// Delete an order for the logged-in user
exports.deleteOrder = async (req, res) => {
  try {
    const userId = req.user.id; 
    const order = await Order.findOneAndDelete({
      _id: req.params.id,
      businessId: req.businessId
    });

    if (!order) {
      return res.status(404).json({ error: "Order not found or not authorized to delete" });
    }

    res.json({ message: "Order deleted successfully" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
