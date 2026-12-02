const mongoose = require('mongoose');
const PurchaseOrder = require('../models/purchaseOrder');
const Supplier = require('../models/supplier');
const { getIO } = require('../config/socket');

/**
 * Purchasing: suppliers and purchase orders are tenant scoped by `businessId`.
 * Totals are always recomputed from items server side; a client supplied
 * `totalAmount` / `totalPrice` is ignored.
 */

const roundMoney = (value) => Math.round(value * 100) / 100;

const badRequest = (message) => Object.assign(new Error(message), { status: 400 });

const processItems = (items) => {
  if (!Array.isArray(items) || items.length === 0) {
    throw badRequest('At least one item is required');
  }

  return items.map((item) => {
    const quantity = Number(item.quantity);
    const unitPrice = Number(item.unitPrice);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw badRequest('Each item needs a positive quantity');
    }
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      throw badRequest('Each item needs a non-negative unit price');
    }
    if (!item.product) {
      throw badRequest('Each item needs a product name');
    }
    return {
      product: String(item.product),
      productId: item.productId,
      quantity,
      unitPrice,
      totalPrice: roundMoney(quantity * unitPrice),
    };
  });
};

const emit = (userId, event, payload) => {
  try {
    getIO().to(`user_${userId}`).emit(event, { ...payload, timestamp: new Date() });
  } catch (error) {
    console.error('Socket.IO emission error:', error.message);
  }
};

// @desc    Get all purchase orders for the current business
// @route   GET /api/purchasing/orders
// @access  Private
exports.getAllPurchaseOrders = async (req, res) => {
  try {
    const { status, priority, page = 1, limit = 50 } = req.query;

    const filter = { businessId: req.businessId };
    if (status) filter.status = status;
    if (priority) filter.priority = priority;

    const orders = await PurchaseOrder.find(filter)
      .populate('supplier', 'name contact email')
      .populate('approvedBy', 'name email')
      .populate('receivedBy', 'name email')
      .sort({ orderDate: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit);

    const total = await PurchaseOrder.countDocuments(filter);

    res.status(200).json({
      orders,
      totalPages: Math.ceil(total / limit),
      currentPage: parseInt(page),
      total,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// @desc    Get single purchase order by ID
// @route   GET /api/purchasing/orders/:id
// @access  Private
exports.getPurchaseOrderById = async (req, res) => {
  try {
    const order = await PurchaseOrder.findOne({
      _id: req.params.id,
      businessId: req.businessId,
    })
      .populate('supplier', 'name contact email address')
      .populate('approvedBy', 'name email')
      .populate('receivedBy', 'name email');

    if (!order) {
      return res.status(404).json({ error: 'Purchase order not found' });
    }

    res.status(200).json(order);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// @desc    Create new purchase order
// @route   POST /api/purchasing/orders
// @access  Private
exports.createPurchaseOrder = async (req, res) => {
  try {
    const { supplier, items, expectedDelivery, notes, priority } = req.body;

    if (!supplier || !expectedDelivery) {
      return res.status(400).json({
        error: 'Missing required fields: supplier and expectedDelivery are required',
      });
    }
    if (!mongoose.isValidObjectId(supplier)) {
      return res.status(400).json({ error: 'Invalid supplier id' });
    }

    const supplierDoc = await Supplier.findOne({ _id: supplier, businessId: req.businessId });
    if (!supplierDoc) {
      return res.status(404).json({ error: 'Supplier not found' });
    }

    const processedItems = processItems(items);
    const totalAmount = roundMoney(processedItems.reduce((sum, item) => sum + item.totalPrice, 0));

    // Sequence per business, with a retry if a concurrent request wins the number.
    let purchaseOrder = null;
    for (let attempt = 0; attempt < 3 && !purchaseOrder; attempt += 1) {
      const orderCount = await PurchaseOrder.countDocuments({ businessId: req.businessId });
      const orderNumber = `PO-${String(orderCount + 1 + attempt).padStart(6, '0')}`;
      try {
        purchaseOrder = await new PurchaseOrder({
          businessId: req.businessId,
          userId: req.user._id,
          orderNumber,
          supplier: supplierDoc._id,
          supplierName: supplierDoc.name,
          items: processedItems,
          totalAmount,
          expectedDelivery,
          notes,
          priority: priority || 'medium',
          status: 'pending',
        }).save();
      } catch (error) {
        if (error.code !== 11000) throw error;
      }
    }

    if (!purchaseOrder) {
      return res.status(409).json({ error: 'Could not allocate a purchase order number, please retry' });
    }

    supplierDoc.totalOrders += 1;
    supplierDoc.lastOrderDate = new Date();
    await supplierDoc.save();

    emit(req.user._id, 'purchase_order_created', { purchaseOrder });

    res.status(201).json({
      message: 'Purchase order created successfully',
      purchaseOrder,
    });
  } catch (error) {
    if (error.name === 'ValidationError') {
      return res.status(400).json({ error: error.message });
    }
    res.status(error.status || 500).json({ error: error.message });
  }
};

// @desc    Update purchase order
// @route   PUT /api/purchasing/orders/:id
// @access  Private
exports.updatePurchaseOrder = async (req, res) => {
  try {
    const order = await PurchaseOrder.findOne({
      _id: req.params.id,
      businessId: req.businessId,
    });

    if (!order) {
      return res.status(404).json({ error: 'Purchase order not found' });
    }

    // Tenant, owner, number and approval trail are never client assignable.
    const { businessId, userId, orderNumber, approvedBy, approvedAt, supplierName, ...updates } = req.body;

    if (updates.items !== undefined) {
      updates.items = processItems(updates.items);
      updates.totalAmount = roundMoney(updates.items.reduce((sum, item) => sum + item.totalPrice, 0));
    } else {
      delete updates.items;
      delete updates.totalAmount;
    }

    Object.assign(order, updates);
    await order.save();
    await order.populate('supplier', 'name contact email');

    emit(req.user._id, 'purchase_order_updated', { purchaseOrder: order });

    res.status(200).json({
      message: 'Purchase order updated successfully',
      purchaseOrder: order,
    });
  } catch (error) {
    if (error.name === 'ValidationError') {
      return res.status(400).json({ error: error.message });
    }
    res.status(error.status || 500).json({ error: error.message });
  }
};

// @desc    Approve purchase order
// @route   PUT /api/purchasing/orders/:id/approve
// @access  Private
exports.approvePurchaseOrder = async (req, res) => {
  try {
    const order = await PurchaseOrder.findOne({
      _id: req.params.id,
      businessId: req.businessId,
    });

    if (!order) {
      return res.status(404).json({ error: 'Purchase order not found' });
    }

    if (order.status !== 'pending') {
      return res.status(400).json({ error: 'Only pending orders can be approved' });
    }

    order.status = 'approved';
    order.approvedBy = req.user._id;
    order.approvedAt = new Date();
    await order.save();

    res.status(200).json({
      message: 'Purchase order approved successfully',
      purchaseOrder: order,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// @desc    Delete purchase order
// @route   DELETE /api/purchasing/orders/:id
// @access  Private
exports.deletePurchaseOrder = async (req, res) => {
  try {
    const order = await PurchaseOrder.findOneAndDelete({
      _id: req.params.id,
      businessId: req.businessId,
    });

    if (!order) {
      return res.status(404).json({ error: 'Purchase order not found' });
    }

    res.status(200).json({ message: 'Purchase order deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// ============ SUPPLIER MANAGEMENT ============

// @desc    Get all suppliers
// @route   GET /api/purchasing/suppliers
// @access  Private
exports.getAllSuppliers = async (req, res) => {
  try {
    const { status, category } = req.query;

    const filter = { businessId: req.businessId };
    if (status) filter.status = status;
    if (category) filter.category = category;

    const suppliers = await Supplier.find(filter).sort({ name: 1 });

    res.status(200).json(suppliers);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// @desc    Create new supplier
// @route   POST /api/purchasing/suppliers
// @access  Private
exports.createSupplier = async (req, res) => {
  try {
    const { businessId, userId, _id, ...payload } = req.body;
    const supplier = new Supplier({
      ...payload,
      businessId: req.businessId,
      userId: req.user._id,
    });

    await supplier.save();

    res.status(201).json({
      message: 'Supplier created successfully',
      supplier,
    });
  } catch (error) {
    res.status(error.name === 'ValidationError' ? 400 : 500).json({ error: error.message });
  }
};

// @desc    Update supplier
// @route   PUT /api/purchasing/suppliers/:id
// @access  Private
exports.updateSupplier = async (req, res) => {
  try {
    const { businessId, userId, _id, ...updates } = req.body;

    const supplier = await Supplier.findOneAndUpdate(
      { _id: req.params.id, businessId: req.businessId },
      updates,
      { new: true, runValidators: true }
    );

    if (!supplier) {
      return res.status(404).json({ error: 'Supplier not found' });
    }

    res.status(200).json({
      message: 'Supplier updated successfully',
      supplier,
    });
  } catch (error) {
    res.status(error.name === 'ValidationError' ? 400 : 500).json({ error: error.message });
  }
};

// @desc    Delete supplier
// @route   DELETE /api/purchasing/suppliers/:id
// @access  Private
exports.deleteSupplier = async (req, res) => {
  try {
    const supplier = await Supplier.findOneAndDelete({
      _id: req.params.id,
      businessId: req.businessId,
    });

    if (!supplier) {
      return res.status(404).json({ error: 'Supplier not found' });
    }

    res.status(200).json({ message: 'Supplier deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
