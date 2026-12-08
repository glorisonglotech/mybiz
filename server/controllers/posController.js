const crypto = require('crypto');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const Business = require('../models/business');
const Product = require('../models/product');
const Customer = require('../models/customer');
const Location = require('../models/location');
const PosSale = require('../models/posSale');
const PosPayment = require('../models/posPayment');
const PosRegister = require('../models/posRegister');
const PosSession = require('../models/posSession');
const InventoryLevel = require('../models/inventoryLevel');
const StockMovement = require('../models/stockMovement');
const Expense = require('../models/expense');
const UserActivity = require('../models/userActivity');

const posSales = require('../services/posSales');
const { setBranchLevel } = require('../services/posInventory');
const { recordLedgerEntry } = require('../services/financialLedger');
const { recordPosAudit } = require('../services/posAudit');
const { buildReceiptPdf } = require('../services/receiptPdf');
const mpesa = require('../services/mpesaDaraja');
const { getUserPermissions } = require('../middlewares/roleMiddleware');

/* ------------------------------ helpers ------------------------------ */

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const money = (value) => Math.round((Number(value) || 0) * 100) / 100;

function fail(res, error) {
  const status = error.status || (error.name === 'ValidationError' ? 400 : 500);
  const body = {
    message: status >= 500 ? 'Something went wrong. Please try again.' : error.message,
  };
  if (error.code) body.code = error.code;
  if (error.conflicts) body.conflicts = error.conflicts;
  if (status >= 500) console.error('POS error:', error);
  return res.status(status).json(body);
}

function parseDate(value, fallback) {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date;
}

/** Start of the day in Africa/Nairobi (fixed +03:00, no DST). */
function startOfNairobiDay(date = new Date()) {
  const shifted = new Date(date.getTime() + 3 * 60 * 60 * 1000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return new Date(`${y}-${m}-${d}T00:00:00+03:00`);
}

function dateRange(query) {
  const from = parseDate(query.from, startOfNairobiDay());
  let to = parseDate(query.to, null);
  if (to) {
    // A bare date means the whole day.
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(query.to))) {
      to = new Date(to.getTime() + 24 * 60 * 60 * 1000 - 1);
    }
  } else {
    to = new Date();
  }
  if (from > to) {
    const swap = from;
    return { from: to, to: swap };
  }
  return { from, to };
}

function mapProduct(product) {
  const variations = (product.variations || []).map((variation) => ({
    _id: variation._id,
    name: variation.name,
    sku: variation.sku,
    barcode: variation.barcode,
    price: variation.price !== undefined && variation.price !== null ? variation.price : product.price,
    stockQuantity: Number(variation.stockQuantity) || 0,
    isActive: variation.isActive !== false,
  }));

  const variantStock = variations
    .filter((variation) => variation.isActive)
    .reduce((sum, variation) => sum + variation.stockQuantity, 0);

  return {
    _id: product._id,
    name: product.name,
    sku: product.sku,
    barcode: product.barcode,
    category: product.category,
    price: product.price,
    stockQuantity: Number(product.stockQuantity) || 0,
    availableStock: variations.length > 0 ? variantStock : Number(product.stockQuantity) || 0,
    reorderLevel: product.reorderLevel,
    status: product.status,
    image: product.image,
    description: product.description,
    taxable: product.taxable !== false,
    trackInventory: product.trackInventory !== false,
    hasVariations: variations.length > 0,
    variations,
    updatedAt: product.updatedAt,
  };
}

function mapSale(sale) {
  if (!sale) return null;
  const source = sale.toObject ? sale.toObject() : sale;
  return {
    ...source,
    refundedAmount: money(source.refundedAmount),
    totalAmount: money(source.totalAmount),
    paidAmount: money(source.paidAmount),
    balanceDue: money(Math.max((source.totalAmount || 0) - (source.paidAmount || 0), 0)),
  };
}

function getPermissions(user) {
  return getUserPermissions(user);
}

/* ------------------------------ terminal ------------------------------ */

exports.getBootstrap = async (req, res) => {
  try {
    const business = req.business;
    const [products, locations, registers, openSessions, customerCount] = await Promise.all([
      Product.find({ businessId: business._id }).sort({ name: 1 }).lean(),
      Location.find({ businessId: business._id, status: { $ne: 'inactive' } }).sort({ name: 1 }).lean(),
      PosRegister.find({ businessId: business._id, status: 'active' }).sort({ name: 1 }).lean(),
      PosSession.find({ businessId: business._id, status: 'open' }).lean(),
      Customer.countDocuments({ businessId: business._id }),
    ]);

    const categories = [...new Set(products.map((product) => product.category).filter(Boolean))].sort();
    const permissions = getPermissions(req.user);

    res.json({
      business: {
        id: business._id,
        name: business.name,
        currency: business.currency,
        taxRate: business.taxRate,
        taxLabel: business.taxLabel,
        taxEnabled: business.taxEnabled,
        subdomain: business.subdomain,
      },
      settings: business.posSettings || {},
      permissions,
      mpesaConfigured: mpesa.isConfigured(),
      products: products.map(mapProduct),
      categories,
      locations,
      registers,
      openSessions,
      customerCount,
      serverTime: new Date().toISOString(),
    });
  } catch (error) {
    fail(res, error);
  }
};

exports.getCatalog = async (req, res) => {
  try {
    const query = { businessId: req.businessId };
    if (req.query.since) {
      const since = parseDate(req.query.since, null);
      if (since) query.updatedAt = { $gt: since };
    }
    const products = await Product.find(query).sort({ name: 1 }).lean();
    const categories = [...new Set(products.map((product) => product.category).filter(Boolean))].sort();
    res.json({
      products: products.map(mapProduct),
      categories,
      serverTime: new Date().toISOString(),
    });
  } catch (error) {
    fail(res, error);
  }
};

exports.searchProducts = async (req, res) => {
  try {
    const term = String(req.query.q || '').trim();
    const filter = { businessId: req.businessId };
    if (req.query.category && req.query.category !== 'all') filter.category = req.query.category;
    if (term) {
      const safe = escapeRegex(term);
      filter.$or = [
        { name: new RegExp(safe, 'i') },
        { sku: new RegExp(safe, 'i') },
        { barcode: new RegExp(safe, 'i') },
        { 'variations.barcode': new RegExp(safe, 'i') },
        { 'variations.sku': new RegExp(safe, 'i') },
      ];
    }
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const products = await Product.find(filter).sort({ name: 1 }).limit(limit).lean();
    res.json({ products: products.map(mapProduct) });
  } catch (error) {
    fail(res, error);
  }
};

exports.lookupBarcode = async (req, res) => {
  try {
    const code = String(req.params.code || '').trim().toUpperCase();
    if (!code) return res.status(400).json({ message: 'Enter or scan a barcode' });

    const product = await Product.findOne({
      businessId: req.businessId,
      $or: [
        { barcode: code },
        { sku: code },
        { 'variations.barcode': code },
        { 'variations.sku': code },
      ],
    }).lean();

    if (!product) return res.status(404).json({ message: 'No product matches that barcode' });

    const variation = (product.variations || []).find(
      (row) =>
        String(row.barcode || '').toUpperCase() === code ||
        String(row.sku || '').toUpperCase() === code
    );

    res.json({
      product: mapProduct(product),
      matchedVariation: variation
        ? {
            _id: variation._id,
            name: variation.name,
            sku: variation.sku,
            barcode: variation.barcode,
            price: variation.price ?? product.price,
            stockQuantity: Number(variation.stockQuantity) || 0,
          }
        : null,
    });
  } catch (error) {
    fail(res, error);
  }
};

exports.assignBarcode = async (req, res) => {
  try {
    const { productId, barcode, variationId, sku } = req.body;
    const code = String(barcode || '').trim().toUpperCase();
    if (!mongoose.isValidObjectId(productId)) {
      return res.status(400).json({ message: 'Choose a product' });
    }
    if (code && (code.length < 4 || code.length > 64)) {
      return res.status(400).json({ message: 'Barcodes must be between 4 and 64 characters' });
    }
    if (!code && !sku) {
      return res.status(400).json({ message: 'Provide a barcode or SKU to assign' });
    }

    const product = await Product.findOne({ _id: productId, businessId: req.businessId });
    if (!product) return res.status(404).json({ message: 'Product not found' });

    if (code) {
      const clash = await Product.findOne({
        businessId: req.businessId,
        _id: { $ne: product._id },
        $or: [{ barcode: code }, { 'variations.barcode': code }],
      }).select('_id');
      if (clash) return res.status(409).json({ message: 'That barcode is already assigned' });

      const variationClash = product.variations.some(
        (row) => String(row.barcode || '') === code && String(row._id) !== String(variationId)
      );
      if (variationClash) {
        return res.status(409).json({ message: 'That barcode is used by another variation' });
      }
    }

    if (variationId) {
      const variation = product.variations.id(variationId);
      if (!variation) return res.status(404).json({ message: 'Variation not found' });
      if (code) variation.barcode = code;
      if (sku) variation.sku = String(sku).trim().toUpperCase();
    } else {
      if (code) product.barcode = code;
      if (sku) product.sku = String(sku).trim().toUpperCase();
    }

    await product.save();

    await recordPosAudit({
      businessId: req.businessId,
      userId: req.user._id,
      action: 'pos_barcode_assigned',
      description: `Barcode ${code || sku} assigned to ${product.name}`,
      entityType: 'product',
      entityId: product._id,
      metadata: { barcode: code, sku, variationId },
      req,
    });

    res.json({ message: 'Barcode saved', product: mapProduct(product) });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'That barcode or SKU is already in use' });
    }
    fail(res, error);
  }
};

/* ------------------------------- sales ------------------------------- */

exports.createSale = async (req, res) => {
  try {
    const payload = { ...req.body };
    if (!payload.idempotencyKey) {
      payload.idempotencyKey = req.get('Idempotency-Key') || crypto.randomUUID();
    }
    if (!payload.source && req.get('X-POS-Source') === 'offline') {
      payload.source = 'offline';
    }

    const result = await posSales.createSale({
      user: req.user,
      business: req.business,
      payload,
      source: payload.source === 'offline' ? 'offline' : 'online',
      req,
    });

    const status = result.duplicate ? 200 : 201;
    return res.status(status).json({
      sale: mapSale(result.sale),
      duplicate: result.duplicate,
      mpesa: result.mpesa,
      receipt: await posSales.buildReceipt(
        result.sale,
        req.business,
        result.sale.locationId
          ? await Location.findOne({ _id: result.sale.locationId, businessId: req.businessId })
          : null
      ),
    });
  } catch (error) {
    if (error.status && error.status < 500) {
      return res.status(error.status).json({
        message: error.message,
        code: error.code,
        conflicts: error.conflicts,
        saleId: error.saleId,
      });
    }
    fail(res, error);
  }
};

exports.listSales = async (req, res) => {
  try {
    const { from, to } = dateRange(req.query);
    const filter = { businessId: req.businessId, createdAt: { $gte: from, $lte: to } };

    if (req.query.status && req.query.status !== 'all') {
      const statuses = String(req.query.status).split(',').filter(Boolean);
      filter.status = { $in: statuses };
    }
    if (req.query.locationId) filter.locationId = req.query.locationId;
    if (req.query.customerId) filter.customerId = req.query.customerId;
    if (req.query.cashierId) filter.cashierId = req.query.cashierId;
    if (req.query.method) filter['payments.method'] = req.query.method;

    if (req.query.q) {
      const safe = escapeRegex(String(req.query.q).trim());
      filter.$or = [
        { saleNumber: new RegExp(safe, 'i') },
        { receiptNumber: new RegExp(safe, 'i') },
        { customerName: new RegExp(safe, 'i') },
        { customerPhone: new RegExp(safe, 'i') },
      ];
    }

    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 25, 1), 100);

    const [sales, total] = await Promise.all([
      PosSale.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      PosSale.countDocuments(filter),
    ]);

    res.set('X-Total-Count', String(total));
    res.json({
      sales: sales.map(mapSale),
      total,
      page,
      limit,
      pages: Math.ceil(total / limit) || 1,
    });
  } catch (error) {
    fail(res, error);
  }
};

async function loadSale(req) {
  const sale = await PosSale.findOne({ _id: req.params.id, businessId: req.businessId });
  if (!sale) {
    const error = new Error('Sale not found');
    error.status = 404;
    throw error;
  }
  return sale;
}

exports.getSale = async (req, res) => {
  try {
    const sale = await loadSale(req);
    const location = sale.locationId
      ? await Location.findOne({ _id: sale.locationId, businessId: req.businessId })
      : null;
    const customer = sale.customerId
      ? await Customer.findOne({ _id: sale.customerId, businessId: req.businessId }).select(
          'name email phone totalOrders totalSpent lastPurchaseAt'
        )
      : null;
    const mpesaPayments = await PosPayment.find({
      businessId: req.businessId,
      saleId: sale._id,
    }).sort({ createdAt: -1 });

    res.json({
      sale: mapSale(sale),
      customer,
      location,
      mpesaPayments,
      receipt: await posSales.buildReceipt(sale, req.business, location),
    });
  } catch (error) {
    fail(res, error);
  }
};

exports.voidSale = async (req, res) => {
  try {
    const sale = await posSales.voidSale({
      saleId: req.params.id,
      business: req.business,
      user: req.user,
      reason: req.body.reason,
      req,
    });
    res.json({ message: 'Sale voided and stock returned', sale: mapSale(sale) });
  } catch (error) {
    fail(res, error);
  }
};

exports.refundSale = async (req, res) => {
  try {
    const sale = await posSales.refundSale({
      saleId: req.params.id,
      business: req.business,
      user: req.user,
      payload: req.body || {},
      req,
    });
    res.json({ message: 'Refund recorded', sale: mapSale(sale) });
  } catch (error) {
    fail(res, error);
  }
};

exports.getReceipt = async (req, res) => {
  try {
    const sale = await loadSale(req);
    const location = sale.locationId
      ? await Location.findOne({ _id: sale.locationId, businessId: req.businessId })
      : null;
    res.json({ receipt: await posSales.buildReceipt(sale, req.business, location) });
  } catch (error) {
    fail(res, error);
  }
};

exports.downloadReceiptPdf = async (req, res) => {
  try {
    const sale = await loadSale(req);
    const location = sale.locationId
      ? await Location.findOne({ _id: sale.locationId, businessId: req.businessId })
      : null;
    const receipt = await posSales.buildReceipt(sale, req.business, location);
    const pdf = buildReceiptPdf(receipt);

    await recordPosAudit({
      businessId: req.businessId,
      userId: req.user._id,
      action: 'pos_receipt_reprinted',
      description: `Receipt PDF downloaded for ${sale.saleNumber}`,
      entityId: sale._id,
      metadata: { format: 'pdf' },
      req,
    });

    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${sale.receiptNumber || sale.saleNumber}.pdf"`,
      'Cache-Control': 'private, no-store',
    });
    res.send(pdf);
  } catch (error) {
    fail(res, error);
  }
};

exports.reprintReceipt = async (req, res) => {
  try {
    const sale = await loadSale(req);
    const location = sale.locationId
      ? await Location.findOne({ _id: sale.locationId, businessId: req.businessId })
      : null;

    await recordPosAudit({
      businessId: req.businessId,
      userId: req.user._id,
      action: 'pos_receipt_reprinted',
      description: `Receipt reprinted for ${sale.saleNumber}`,
      entityId: sale._id,
      metadata: { format: req.body.format || 'thermal' },
      req,
    });

    res.json({
      message: 'Receipt ready to print',
      receipt: await posSales.buildReceipt(sale, req.business, location),
    });
  } catch (error) {
    fail(res, error);
  }
};

/* ------------------------------- M-Pesa ------------------------------ */

exports.initiateMpesa = async (req, res) => {
  try {
    const result = await posSales.startMpesaPayment({
      saleId: req.params.id,
      paymentId: req.body.paymentId,
      business: req.business,
      user: req.user,
      req,
    });
    res.json({
      message: result.message || 'Check the phone for the M-Pesa prompt',
      checkoutRequestId: result.checkoutRequestId,
      sale: mapSale(result.sale),
    });
  } catch (error) {
    fail(res, error);
  }
};

exports.mpesaCallback = async (req, res) => {
  try {
    const result = await posSales.applyMpesaCallback(req.body);
    res.status(200).json({
      ResponseCode: '0',
      ResponseDesc: result.matched ? 'Callback processed' : 'Callback acknowledged',
    });
  } catch (error) {
    console.error('POS M-Pesa callback error:', error.message);
    res.status(400).json({ ResponseCode: '1', ResponseDesc: 'Invalid callback' });
  }
};

exports.getMpesaPayment = async (req, res) => {
  try {
    const payment = await PosPayment.findOne({
      _id: req.params.id,
      businessId: req.businessId,
    }).lean();
    if (!payment) return res.status(404).json({ message: 'Payment not found' });
    res.json({ payment });
  } catch (error) {
    fail(res, error);
  }
};

exports.reconcileMpesa = async (req, res) => {
  try {
    const result = await posSales.reconcileMpesaPayment({
      paymentId: req.params.id,
      businessId: req.businessId,
      user: req.user,
      req,
    });
    res.json({
      message: `M-Pesa payment ${result.payment.status}`,
      payment: result.payment,
      changed: result.changed,
    });
  } catch (error) {
    fail(res, error);
  }
};

exports.listMpesaPayments = async (req, res) => {
  try {
    const filter = { businessId: req.businessId };
    if (req.query.status) filter.status = req.query.status;
    if (req.query.saleId) filter.saleId = req.query.saleId;
    const payments = await PosPayment.find(filter).sort({ createdAt: -1 }).limit(100).lean();
    res.json({ payments });
  } catch (error) {
    fail(res, error);
  }
};

/* ------------------------------ registers ---------------------------- */

exports.listRegisters = async (req, res) => {
  try {
    const registers = await PosRegister.find({ businessId: req.businessId }).sort({ name: 1 }).lean();
    const openSessions = await PosSession.find({
      businessId: req.businessId,
      status: 'open',
    }).lean();
    const sessionByRegister = new Map(
      openSessions.map((session) => [String(session.registerId), session])
    );
    const locations = await Location.find({ businessId: req.businessId }).lean();
    const locationById = new Map(locations.map((location) => [String(location._id), location]));

    res.json({
      registers: registers.map((register) => ({
        ...register,
        location: locationById.get(String(register.locationId)) || null,
        openSession: sessionByRegister.get(String(register._id)) || null,
      })),
    });
  } catch (error) {
    fail(res, error);
  }
};

async function uniqueRegisterCode(businessId, name) {
  const base = String(name).replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 16) || 'REG';
  let candidate = base;
  for (let i = 2; i <= 99; i += 1) {
    const exists = await PosRegister.exists({ businessId, code: candidate });
    if (!exists) return candidate;
    candidate = `${base}-${i}`;
  }
  return `${base}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

exports.createRegister = async (req, res) => {
  try {
    const { name, locationId, defaultFloat, code } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ message: 'Give the register a name' });
    }
    if (!mongoose.isValidObjectId(locationId)) {
      return res.status(400).json({ message: 'Choose the branch this register belongs to' });
    }
    const location = await Location.findOne({ _id: locationId, businessId: req.businessId });
    if (!location) return res.status(404).json({ message: 'Branch not found' });

    const resolvedCode = code
      ? String(code).trim().toUpperCase().slice(0, 40)
      : await uniqueRegisterCode(req.businessId, name);

    const register = await PosRegister.create({
      businessId: req.businessId,
      locationId,
      name: String(name).trim().slice(0, 120),
      code: resolvedCode,
      defaultFloat: Math.max(Number(defaultFloat) || 0, 0),
      createdBy: req.user._id,
    });

    await recordPosAudit({
      businessId: req.businessId,
      userId: req.user._id,
      action: 'pos_register_opened',
      description: `Register ${register.name} created at ${location.name}`,
      entityType: 'pos_register',
      entityId: register._id,
      metadata: { code: register.code, locationId: String(locationId) },
      req,
    });

    res.status(201).json({ register });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'A register with that code already exists' });
    }
    fail(res, error);
  }
};

exports.updateRegister = async (req, res) => {
  try {
    const register = await PosRegister.findOne({
      _id: req.params.id,
      businessId: req.businessId,
    });
    if (!register) return res.status(404).json({ message: 'Register not found' });

    if (req.body.name !== undefined) register.name = String(req.body.name).trim().slice(0, 120);
    if (req.body.defaultFloat !== undefined) {
      register.defaultFloat = Math.max(Number(req.body.defaultFloat) || 0, 0);
    }
    if (req.body.status !== undefined) {
      if (!['active', 'inactive'].includes(req.body.status)) {
        return res.status(400).json({ message: 'Invalid register status' });
      }
      if (req.body.status === 'inactive') {
        const open = await PosSession.exists({ registerId: register._id, status: 'open' });
        if (open) {
          return res.status(409).json({ message: 'Close the open session before deactivating' });
        }
      }
      register.status = req.body.status;
    }
    if (req.body.locationId !== undefined) {
      if (register.locationId && String(register.locationId) !== String(req.body.locationId)) {
        const open = await PosSession.exists({ registerId: register._id, status: 'open' });
        if (open) {
          return res.status(409).json({ message: 'Close the open session before moving a register' });
        }
        const location = await Location.findOne({
          _id: req.body.locationId,
          businessId: req.businessId,
        });
        if (!location) return res.status(404).json({ message: 'Branch not found' });
        register.locationId = location._id;
      }
    }
    if (req.body.code !== undefined) {
      register.code = String(req.body.code).trim().toUpperCase().slice(0, 40);
    }

    await register.save();
    res.json({ message: 'Register updated', register });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'A register with that code already exists' });
    }
    fail(res, error);
  }
};

/* -------------------------------- shifts ----------------------------- */

exports.currentSessions = async (req, res) => {
  try {
    const filter = { businessId: req.businessId, status: 'open' };
    if (req.query.registerId) filter.registerId = req.query.registerId;
    const sessions = await PosSession.find(filter).sort({ openedAt: -1 }).lean();
    const registers = await PosRegister.find({ businessId: req.businessId }).lean();
    const registerById = new Map(registers.map((register) => [String(register._id), register]));

    const enriched = [];
    for (const session of sessions) {
      enriched.push({
        ...session,
        register: registerById.get(String(session.registerId)) || null,
        summary: await posSales.computeSessionSummary(session),
      });
    }
    res.json({ sessions: enriched });
  } catch (error) {
    fail(res, error);
  }
};

exports.openSession = async (req, res) => {
  try {
    const { registerId, openingFloat, notes } = req.body;
    const register = await PosRegister.findOne({
      _id: registerId,
      businessId: req.businessId,
      status: 'active',
    });
    if (!register) return res.status(404).json({ message: 'Register not found' });

    await posSales.assertLocationAccess(req.user, req.businessId, register.locationId);

    const existing = await PosSession.findOne({ registerId: register._id, status: 'open' });
    if (existing) {
      return res.status(409).json({
        message: 'This register already has an open session',
        session: existing,
      });
    }

    const session = await PosSession.create({
      businessId: req.businessId,
      registerId: register._id,
      locationId: register.locationId,
      openedBy: req.user._id,
      openedByName: req.user.name,
      openingFloat: Math.max(Number(openingFloat) || 0, 0),
      notes: notes ? String(notes).slice(0, 1000) : undefined,
      status: 'open',
    });

    await recordPosAudit({
      businessId: req.businessId,
      userId: req.user._id,
      action: 'pos_register_opened',
      description: `Session opened on ${register.name} with float ${openingFloat || 0}`,
      entityType: 'pos_session',
      entityId: session._id,
      metadata: { registerId: String(register._id), openingFloat: session.openingFloat },
      req,
    });

    res.status(201).json({
      message: 'Register session opened',
      session,
      summary: await posSales.computeSessionSummary(session),
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'This register already has an open session' });
    }
    fail(res, error);
  }
};

exports.getSession = async (req, res) => {
  try {
    const session = await PosSession.findOne({
      _id: req.params.id,
      businessId: req.businessId,
    }).lean();
    if (!session) return res.status(404).json({ message: 'Session not found' });
    const register = await PosRegister.findOne({
      _id: session.registerId,
      businessId: req.businessId,
    }).lean();
    res.json({ session, register, summary: await posSales.computeSessionSummary(session) });
  } catch (error) {
    fail(res, error);
  }
};

exports.closeSession = async (req, res) => {
  try {
    const { countedCash, notes } = req.body;
    const session = await PosSession.findOne({
      _id: req.params.id,
      businessId: req.businessId,
      status: 'open',
    });
    if (!session) return res.status(404).json({ message: 'Open session not found' });

    const counted = Number(countedCash);
    if (!Number.isFinite(counted) || counted < 0) {
      return res.status(400).json({ message: 'Enter the cash counted in the drawer' });
    }

    const pending = await PosSale.countDocuments({
      businessId: req.businessId,
      sessionId: session._id,
      status: 'awaiting_payment',
    });
    if (pending > 0) {
      return res.status(409).json({
        message: `${pending} sale${pending === 1 ? '' : 's'} are still waiting for payment. Settle or void them before closing.`,
        code: 'PAYMENT_PENDING',
      });
    }

    // Re-read inside the service so the expected cash reflects every movement.
    const fresh = await PosSession.findOne({ _id: session._id, businessId: req.businessId });
    const summary = await posSales.computeSessionSummary(fresh);

    fresh.status = 'closed';
    fresh.closedAt = new Date();
    fresh.closedBy = req.user._id;
    fresh.closedByName = req.user.name;
    fresh.countedCash = money(counted);
    fresh.expectedCash = summary.expectedCash;
    fresh.discrepancy = money(counted - summary.expectedCash);
    fresh.notes = notes ? String(notes).slice(0, 1000) : fresh.notes;
    fresh.totalSales = summary.grossSales;
    fresh.salesCount = summary.salesCount;
    fresh.cashSales = summary.methods.cash;
    fresh.mpesaSales = summary.methods.mpesa;
    fresh.cardSales = summary.methods.card;
    fresh.bankSales = summary.methods.bank;
    fresh.refundsTotal = summary.refunds;
    await fresh.save();

    await recordPosAudit({
      businessId: req.businessId,
      userId: req.user._id,
      action: 'pos_register_closed',
      description: `Session closed. Expected ${summary.expectedCash}, counted ${counted}, difference ${money(counted - summary.expectedCash)}`,
      entityType: 'pos_session',
      entityId: fresh._id,
      riskLevel: Math.abs(counted - summary.expectedCash) > 0 ? 'medium' : 'low',
      metadata: {
        expectedCash: summary.expectedCash,
        countedCash: money(counted),
        discrepancy: money(counted - summary.expectedCash),
      },
      req,
    });

    res.json({ message: 'Session closed', session: fresh, summary });
  } catch (error) {
    fail(res, error);
  }
};

exports.sessionMovement = async (req, res) => {
  try {
    const { type, amount, reason, direction } = req.body;
    if (!['deposit', 'withdrawal', 'expense', 'adjustment'].includes(type)) {
      return res.status(400).json({ message: 'Unsupported cash movement' });
    }
    if (!['in', 'out'].includes(direction)) {
      return res.status(400).json({ message: 'Direction must be in or out' });
    }
    const numeric = Number(amount);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      return res.status(400).json({ message: 'Amount must be greater than zero' });
    }
    if ((type === 'expense' || type === 'withdrawal') && !String(reason || '').trim()) {
      return res.status(400).json({ message: 'A reason is required for this movement' });
    }

    const session = await PosSession.findOne({
      _id: req.params.id,
      businessId: req.businessId,
      status: 'open',
    });
    if (!session) return res.status(404).json({ message: 'Open session not found' });

    const movementId = crypto.randomUUID();
    const reference = `cashmove:${movementId}`;
    let expenseId;

    if (type === 'expense') {
      const expense = await Expense.create({
        businessId: req.businessId,
        userId: req.user._id,
        title: String(reason).slice(0, 200),
        amount: money(numeric),
        category: 'pos_expense',
        notes: `Cash expense from register session ${session._id}`,
        date: new Date(),
      });
      expenseId = expense._id;
      await recordLedgerEntry({
        businessId: req.businessId,
        userId: req.user._id,
        type: 'expense',
        amount: money(numeric),
        description: `POS expense: ${reason}`,
        category: 'pos_expense',
        reference: `posexpense:${expense._id}`,
        notes: 'Register cash expense',
      });
    }

    await posSales.addSessionMovement({
      sessionId: session._id,
      type,
      direction,
      amount: money(numeric),
      method: 'cash',
      reason: String(reason || type).slice(0, 300),
      reference,
      expenseId,
      user: req.user,
    });

    await recordPosAudit({
      businessId: req.businessId,
      userId: req.user._id,
      action: 'pos_cash_movement',
      description: `${type} of ${numeric} (${direction}) on session ${session._id}`,
      entityType: 'pos_session',
      entityId: session._id,
      metadata: { type, direction, amount: money(numeric), reason: reason || '' },
      req,
    });

    const fresh = await PosSession.findOne({ _id: session._id, businessId: req.businessId });
    res.json({
      message: 'Cash movement recorded',
      session: fresh,
      summary: await posSales.computeSessionSummary(fresh),
    });
  } catch (error) {
    fail(res, error);
  }
};

exports.listSessions = async (req, res) => {
  try {
    const { from, to } = dateRange(req.query);
    const filter = { businessId: req.businessId, openedAt: { $gte: from, $lte: to } };
    if (req.query.locationId) filter.locationId = req.query.locationId;
    if (req.query.status) filter.status = req.query.status;
    const sessions = await PosSession.find(filter).sort({ openedAt: -1 }).limit(100).lean();
    res.json({ sessions });
  } catch (error) {
    fail(res, error);
  }
};

/* ------------------------------- inventory --------------------------- */

exports.getLevels = async (req, res) => {
  try {
    const { locationId } = req.query;
    if (!mongoose.isValidObjectId(locationId)) {
      return res.status(400).json({ message: 'Choose a branch' });
    }
    await posSales.assertLocationAccess(req.user, req.businessId, locationId);
    const levels = await InventoryLevel.find({
      businessId: req.businessId,
      locationId,
    }).lean();
    const products = await Product.find({
      _id: { $in: levels.map((level) => level.productId) },
      businessId: req.businessId,
    }).select('name sku price reorderLevel').lean();
    const productById = new Map(products.map((product) => [String(product._id), product]));

    res.json({
      levels: levels.map((level) => ({
        ...level,
        product: productById.get(String(level.productId)) || null,
      })),
    });
  } catch (error) {
    fail(res, error);
  }
};

exports.setLevel = async (req, res) => {
  try {
    const { locationId, productId, quantity, note } = req.body;
    if (!mongoose.isValidObjectId(locationId) || !mongoose.isValidObjectId(productId)) {
      return res.status(400).json({ message: 'Choose a branch and a product' });
    }
    await posSales.assertLocationAccess(req.user, req.businessId, locationId);
    const result = await setBranchLevel({
      businessId: req.businessId,
      locationId,
      productId,
      quantity,
      userId: req.user._id,
      note,
    });

    await recordPosAudit({
      businessId: req.businessId,
      userId: req.user._id,
      action: 'pos_cash_movement',
      description: `Branch stock set to ${quantity}`,
      entityType: 'product',
      entityId: productId,
      metadata: { locationId, quantity, delta: result.delta },
      req,
    });

    res.json({ message: 'Branch stock saved', ...result });
  } catch (error) {
    fail(res, error);
  }
};

exports.stockMovements = async (req, res) => {
  try {
    const { from, to } = dateRange(req.query);
    const filter = { businessId: req.businessId, createdAt: { $gte: from, $lte: to } };
    if (req.query.productId) filter.productId = req.query.productId;
    if (req.query.locationId) filter.locationId = req.query.locationId;
    if (req.query.type) filter.type = req.query.type;
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);
    const movements = await StockMovement.find(filter)
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
    res.json({ movements });
  } catch (error) {
    fail(res, error);
  }
};

/* ------------------------------- settings ---------------------------- */

const EDITABLE_SETTINGS = [
  'enabled',
  'requireOpenSession',
  'taxInclusive',
  'allowPriceOverride',
  'receiptHeader',
  'receiptFooter',
  'showLogoOnReceipt',
  'lowStockAlerts',
  'autoCreateOrder',
];

exports.getSettings = async (req, res) => {
  try {
    res.json({
      settings: req.business.posSettings || {},
      business: {
        name: req.business.name,
        currency: req.business.currency,
        taxRate: req.business.taxRate,
        taxLabel: req.business.taxLabel,
        taxEnabled: req.business.taxEnabled,
        subdomain: req.business.subdomain,
      },
      mpesaConfigured: mpesa.isConfigured(),
    });
  } catch (error) {
    fail(res, error);
  }
};

exports.updateSettings = async (req, res) => {
  try {
    const business = await Business.findById(req.businessId);
    if (!business) return res.status(404).json({ message: 'Business not found' });

    const settings = business.posSettings || {};
    for (const field of EDITABLE_SETTINGS) {
      if (req.body[field] === undefined) continue;
      if (typeof settings[field] === 'boolean' || ['receiptHeader', 'receiptFooter'].includes(field)) {
        // handled below
      }
      if (field === 'receiptHeader' || field === 'receiptFooter') {
        settings[field] = String(req.body[field] || '').slice(0, 300);
      } else {
        settings[field] = Boolean(req.body[field]);
      }
    }

    if (req.body.defaultRegisterId !== undefined) {
      if (!req.body.defaultRegisterId) {
        settings.defaultRegisterId = undefined;
      } else {
        const register = await PosRegister.findOne({
          _id: req.body.defaultRegisterId,
          businessId: req.businessId,
          status: 'active',
        });
        if (!register) return res.status(400).json({ message: 'Default register not found' });
        settings.defaultRegisterId = register._id;
      }
    }

    business.posSettings = settings;
    await business.save();

    await recordPosAudit({
      businessId: req.businessId,
      userId: req.user._id,
      action: 'pos_settings_updated',
      description: 'POS settings updated',
      entityType: 'setting',
      metadata: { fields: Object.keys(req.body) },
      req,
    });

    res.json({ message: 'POS settings saved', settings: business.posSettings });
  } catch (error) {
    fail(res, error);
  }
};

/* ------------------------------- reports ----------------------------- */

exports.reportsSummary = async (req, res) => {
  try {
    const { from, to } = dateRange(req.query);
    const match = {
      businessId: new mongoose.Types.ObjectId(req.businessId),
      createdAt: { $gte: from, $lte: to },
      status: { $in: ['completed', 'partially_refunded', 'refunded'] },
    };
    if (req.query.locationId) {
      match.locationId = new mongoose.Types.ObjectId(req.query.locationId);
    }

    const [facet] = await PosSale.aggregate([
      { $match: match },
      {
        $facet: {
          totals: [
            {
              $group: {
                _id: null,
                grossSales: { $sum: '$totalAmount' },
                tax: { $sum: '$taxAmount' },
                discounts: { $sum: '$discountAmount' },
                refunds: { $sum: '$refundedAmount' },
                count: { $sum: 1 },
                units: { $sum: { $sum: '$items.quantity' } },
              },
            },
          ],
          methods: [
            { $unwind: '$payments' },
            { $match: { 'payments.status': 'completed' } },
            {
              $group: {
                _id: '$payments.method',
                amount: { $sum: '$payments.amount' },
                count: { $sum: 1 },
              },
            },
            { $sort: { amount: -1 } },
          ],
          topProducts: [
            { $unwind: '$items' },
            {
              $group: {
                _id: '$items.productId',
                name: { $first: '$items.name' },
                quantity: { $sum: '$items.quantity' },
                revenue: { $sum: '$items.lineTotal' },
              },
            },
            { $sort: { revenue: -1 } },
            { $limit: 10 },
          ],
          byDay: [
            {
              $group: {
                _id: {
                  $dateToString: {
                    format: '%Y-%m-%d',
                    date: '$createdAt',
                    timezone: 'Africa/Nairobi',
                  },
                },
                sales: { $sum: '$totalAmount' },
                count: { $sum: 1 },
              },
            },
            { $sort: { _id: 1 } },
          ],
          byCashier: [
            {
              $group: {
                _id: '$cashierId',
                name: { $first: '$cashierName' },
                sales: { $sum: '$totalAmount' },
                count: { $sum: 1 },
              },
            },
            { $sort: { sales: -1 } },
          ],
          byLocation: [
            {
              $group: {
                _id: '$locationId',
                sales: { $sum: '$totalAmount' },
                count: { $sum: 1 },
              },
            },
            { $sort: { sales: -1 } },
          ],
          byHour: [
            {
              $group: {
                _id: {
                  $hour: { date: '$createdAt', timezone: 'Africa/Nairobi' },
                },
                sales: { $sum: '$totalAmount' },
                count: { $sum: 1 },
              },
            },
            { $sort: { _id: 1 } },
          ],
        },
      },
    ]);

    const totals = facet?.totals?.[0] || {
      grossSales: 0,
      tax: 0,
      discounts: 0,
      refunds: 0,
      count: 0,
      units: 0,
    };

    const locationIds = (facet?.byLocation || []).map((row) => row._id).filter(Boolean);
    const locations = await Location.find({
      _id: { $in: locationIds },
      businessId: req.businessId,
    }).lean();
    const locationById = new Map(locations.map((location) => [String(location._id), location]));

    const awaiting = await PosSale.countDocuments({
      businessId: req.businessId,
      createdAt: { $gte: from, $lte: to },
      status: 'awaiting_payment',
    });

    res.json({
      range: { from, to },
      totals: {
        grossSales: money(totals.grossSales),
        netSales: money(totals.grossSales - totals.refunds),
        refunds: money(totals.refunds),
        tax: money(totals.tax),
        discounts: money(totals.discounts),
        transactions: totals.count,
        units: money(totals.units),
        averageSale: totals.count > 0 ? money(totals.grossSales / totals.count) : 0,
        awaitingPayment: awaiting,
      },
      methods: (facet?.methods || []).map((row) => ({
        method: row._id,
        amount: money(row.amount),
        count: row.count,
      })),
      topProducts: (facet?.topProducts || []).map((row) => ({
        productId: row._id,
        name: row.name,
        quantity: money(row.quantity),
        revenue: money(row.revenue),
      })),
      byDay: (facet?.byDay || []).map((row) => ({
        date: row._id,
        sales: money(row.sales),
        count: row.count,
      })),
      byCashier: (facet?.byCashier || []).map((row) => ({
        cashierId: row._id,
        name: row.name,
        sales: money(row.sales),
        count: row.count,
      })),
      byLocation: (facet?.byLocation || []).map((row) => ({
        locationId: row._id,
        name: row._id ? locationById.get(String(row._id))?.name || 'Unknown branch' : 'Unassigned',
        sales: money(row.sales),
        count: row.count,
      })),
      byHour: (facet?.byHour || []).map((row) => ({
        hour: row._id,
        sales: money(row.sales),
        count: row.count,
      })),
    });
  } catch (error) {
    fail(res, error);
  }
};

/* -------------------------------- audit ------------------------------ */

exports.listAudit = async (req, res) => {
  try {
    const { from, to } = dateRange(req.query);
    const filter = {
      businessId: req.businessId,
      category: 'pos',
      timestamp: { $gte: from, $lte: to },
    };
    if (req.query.action) filter.action = req.query.action;
    if (req.query.saleId) filter.entityId = req.query.saleId;

    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);

    const [logs, total] = await Promise.all([
      UserActivity.find(filter)
        .sort({ timestamp: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      UserActivity.countDocuments(filter),
    ]);

    res.set('X-Total-Count', String(total));
    res.json({ logs, total, page, limit });
  } catch (error) {
    fail(res, error);
  }
};

/* ------------------------------ customers ---------------------------- */

exports.listCustomers = async (req, res) => {
  try {
    const query = { businessId: req.businessId };
    const term = String(req.query.q || '').trim();
    if (term) {
      const safe = escapeRegex(term);
      query.$or = [
        { name: new RegExp(safe, 'i') },
        { email: new RegExp(safe, 'i') },
        { phone: new RegExp(safe, 'i') },
      ];
    }
    const customers = await Customer.find(query)
      .select('name email phone totalOrders totalSpent lastPurchaseAt source')
      .sort({ totalSpent: -1, name: 1 })
      .limit(25)
      .lean();
    res.json({ customers });
  } catch (error) {
    fail(res, error);
  }
};

exports.createCustomer = async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const phone = String(req.body.phone || '').trim();

    if (!name) return res.status(400).json({ message: 'Customer name is required' });

    if (email) {
      const existing = await Customer.findOne({ businessId: req.businessId, email });
      if (existing) {
        return res.status(200).json({ customer: existing, existing: true });
      }
      const otherTenant = await Customer.findOne({ email });
      if (otherTenant) {
        return res.status(409).json({
          message: 'That email is already used by a customer of another business',
        });
      }
    }

    const internalEmail = email || `pos.${crypto.randomBytes(8).toString('hex')}@pos.mybiz.local`;
    const password = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 12);

    const customer = await Customer.create({
      businessId: req.businessId,
      name,
      email: internalEmail,
      phone: phone || undefined,
      password,
      invitedBy: req.user._id,
      usedInviteCode: `POS-${req.businessId}`,
      source: 'pos',
      notes: req.body.notes ? String(req.body.notes).slice(0, 1000) : undefined,
      address: req.body.address ? { street: String(req.body.address).slice(0, 200) } : undefined,
    });

    res.status(201).json({ customer, existing: false });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'That email is already registered' });
    }
    fail(res, error);
  }
};

exports.customerHistory = async (req, res) => {
  try {
    const customer = await Customer.findOne({
      _id: req.params.id,
      businessId: req.businessId,
    }).lean();
    if (!customer) return res.status(404).json({ message: 'Customer not found' });

    const [sales, totals] = await Promise.all([
      PosSale.find({ businessId: req.businessId, customerId: customer._id })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
      PosSale.aggregate([
        {
          $match: {
            businessId: new mongoose.Types.ObjectId(req.businessId),
            customerId: new mongoose.Types.ObjectId(customer._id),
            status: { $in: ['completed', 'partially_refunded', 'refunded'] },
          },
        },
        {
          $group: {
            _id: null,
            totalSpent: { $sum: '$totalAmount' },
            orders: { $sum: 1 },
            lastPurchaseAt: { $max: '$createdAt' },
          },
        },
      ]),
    ]);

    res.json({
      customer,
      sales: sales.map(mapSale),
      totals: totals[0] || { totalSpent: 0, orders: 0, lastPurchaseAt: null },
    });
  } catch (error) {
    fail(res, error);
  }
};

/* ------------------------------- offline ----------------------------- */

exports.syncSales = async (req, res) => {
  try {
    const sales = Array.isArray(req.body.sales) ? req.body.sales : [];
    if (sales.length === 0) return res.json({ results: [], synced: 0, duplicates: 0, conflicts: 0, failed: 0 });
    if (sales.length > 50) {
      return res.status(400).json({ message: 'Send at most 50 offline sales per sync' });
    }

    const results = [];
    for (const payload of sales) {
      const offlineId = payload.offlineId ? String(payload.offlineId).slice(0, 128) : undefined;
      try {
        if (!payload.idempotencyKey && offlineId) payload.idempotencyKey = offlineId;
        const result = await posSales.createSale({
          user: req.user,
          business: req.business,
          payload,
          source: 'sync',
          req,
        });
        results.push({
          offlineId,
          idempotencyKey: payload.idempotencyKey,
          status: result.duplicate ? 'duplicate' : 'synced',
          sale: mapSale(result.sale),
        });
      } catch (error) {
        const conflict = [
          'INSUFFICIENT_STOCK',
          'INSUFFICIENT_BRANCH_STOCK',
          'PRODUCT_UNAVAILABLE',
        ].includes(error.code);
        results.push({
          offlineId,
          idempotencyKey: payload.idempotencyKey,
          status: conflict ? 'conflict' : 'failed',
          code: error.code,
          message: error.message,
          conflicts: error.conflicts,
        });
      }
    }

    const counts = results.reduce(
      (acc, row) => {
        acc[row.status] = (acc[row.status] || 0) + 1;
        return acc;
      },
      { synced: 0, duplicate: 0, conflict: 0, failed: 0 }
    );

    await recordPosAudit({
      businessId: req.businessId,
      userId: req.user._id,
      action: 'pos_sync_completed',
      description: `Offline sync: ${counts.synced || 0} synced, ${counts.duplicate || 0} duplicates, ${counts.conflict || 0} conflicts`,
      metadata: counts,
      req,
    });

    res.json({
      results,
      synced: counts.synced || 0,
      duplicates: counts.duplicate || 0,
      conflicts: counts.conflict || 0,
      failed: counts.failed || 0,
    });
  } catch (error) {
    fail(res, error);
  }
};
