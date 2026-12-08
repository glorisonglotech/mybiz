const crypto = require('crypto');
const Business = require('../models/business');
const Product = require('../models/product');
const Customer = require('../models/customer');
const Location = require('../models/location');
const PosSale = require('../models/posSale');
const PosPayment = require('../models/posPayment');
const PosSession = require('../models/posSession');
const PosRegister = require('../models/posRegister');
const Order = require('../models/order');
const { toCents, fromCents } = require('./invoiceMath');
const { computeSaleTotals, normalizePayments, httpError } = require('./posPricing');
const { deductForSale, restoreForSale } = require('./posInventory');
const { recordLedgerEntry } = require('./financialLedger');
const { recordPosAudit } = require('./posAudit');
const mpesa = require('./mpesaDaraja');
const { getUserPermissions } = require('../middlewares/roleMiddleware');

/**
 * POS sale orchestration.
 *
 * Ordering matters: idempotency row first, then atomic stock deduction, then
 * payment side effects. Every side effect is keyed so retries and callbacks
 * cannot double count revenue, cash or customer spend.
 */

function lintId(value, fallbackPrefix = 'pos') {
  const text = value ? String(value).trim() : '';
  if (!text) return `${fallbackPrefix}-${crypto.randomUUID()}`;
  return text.slice(0, 128);
}

async function assertLocationAccess(user, businessId, locationId) {
  if (!locationId) return null;
  const location = await Location.findOne({ _id: locationId, businessId });
  if (!location) throw httpError('Branch not found', 404, 'LOCATION_NOT_FOUND');

  const restricted = Array.isArray(user.locationIds) && user.locationIds.length > 0;
  const exempt = ['super_admin', 'admin'].includes(user.role);
  if (restricted && !exempt) {
    const allowed = user.locationIds.map((id) => String(id)).includes(String(locationId));
    if (!allowed) throw httpError('You are not assigned to this branch', 403, 'LOCATION_FORBIDDEN');
  }
  return location;
}

async function resolveContext({ user, business, payload }) {
  const settings = business.posSettings || {};
  let register = null;
  let session = null;
  let location = null;

  if (payload.registerId) {
    register = await PosRegister.findOne({
      _id: payload.registerId,
      businessId: business._id,
      status: 'active',
    });
    if (!register) throw httpError('Cash register not found', 404, 'REGISTER_NOT_FOUND');
    location = await assertLocationAccess(user, business._id, register.locationId);
  }

  if (payload.locationId) {
    const requested = await assertLocationAccess(user, business._id, payload.locationId);
    if (register && String(register.locationId) !== String(requested._id)) {
      throw httpError('The register belongs to a different branch', 400, 'REGISTER_LOCATION_MISMATCH');
    }
    location = requested;
  }

  if (payload.sessionId) {
    session = await PosSession.findOne({
      _id: payload.sessionId,
      businessId: business._id,
      status: 'open',
    });
    if (!session) throw httpError('That register session is not open', 400, 'SESSION_NOT_OPEN');
    if (!register) {
      register = await PosRegister.findOne({ _id: session.registerId, businessId: business._id });
    }
    if (!location) location = await assertLocationAccess(user, business._id, session.locationId);
  }

  if (register && !session) {
    session = await PosSession.findOne({ registerId: register._id, status: 'open' });
  }

  if (!register && settings.defaultRegisterId) {
    const fallback = await PosRegister.findOne({
      _id: settings.defaultRegisterId,
      businessId: business._id,
      status: 'active',
    });
    if (fallback) {
      register = fallback;
      if (!location) location = await assertLocationAccess(user, business._id, fallback.locationId);
      if (!session) session = await PosSession.findOne({ registerId: fallback._id, status: 'open' });
    }
  }

  if (settings.requireOpenSession && !session) {
    throw httpError(
      'Open a register session before taking payments',
      400,
      'SESSION_REQUIRED'
    );
  }

  return { register, session, location, settings };
}

async function resolveItems(business, rawItems, { allowOverride }) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw httpError('Add at least one product to the sale');
  }
  if (rawItems.length > 200) throw httpError('A sale cannot have more than 200 lines');

  const ids = rawItems.map((item) => item?.productId).filter(Boolean);
  if (ids.length !== rawItems.length) throw httpError('Every line needs a product');

  const products = await Product.find({ _id: { $in: ids }, businessId: business._id });
  const byId = new Map(products.map((product) => [String(product._id), product]));

  return rawItems.map((raw, index) => {
    const product = byId.get(String(raw.productId));
    if (!product) throw httpError(`Product on line ${index + 1} is not available`, 404);

    const variation = raw.variationId
      ? product.variations.id(raw.variationId)
      : null;
    if (raw.variationId && !variation) {
      throw httpError(`The selected variation for ${product.name} no longer exists`, 400);
    }

    const basePrice = variation && variation.price !== undefined && variation.price !== null
      ? Number(variation.price)
      : Number(product.price);

    let unitPrice = basePrice;
    if (raw.unitPrice !== undefined && raw.unitPrice !== null && raw.unitPrice !== '') {
      const proposed = Number(raw.unitPrice);
      if (!Number.isFinite(proposed) || proposed < 0) {
        throw httpError(`Line ${index + 1} has an invalid price`);
      }
      if (Math.abs(proposed - basePrice) > 0.009) {
        if (!allowOverride || business.posSettings?.allowPriceOverride === false) {
          throw httpError(
            'Price overrides are not allowed for your role',
            403,
            'PRICE_OVERRIDE_FORBIDDEN'
          );
        }
        unitPrice = proposed;
      }
    }

    return {
      productId: product._id,
      name: product.name,
      sku: product.sku,
      barcode: variation?.barcode || product.barcode,
      variationId: variation?._id,
      variationName: variation?.name,
      variationSku: variation?.sku,
      quantity: Number(raw.quantity),
      unitPrice,
      costPrice: Number(product.costPrice) || 0,
      taxable: product.taxable !== false,
      trackInventory: product.trackInventory !== false,
      discountAmount: raw.discountAmount,
      discountPercent: raw.discountPercent,
    };
  });
}

function appliedCents(payment) {
  const value = payment.appliedAmount !== undefined && payment.appliedAmount !== null
    ? payment.appliedAmount
    : payment.amount;
  return toCents(value);
}

function sumCompletedPayments(payments) {
  return payments
    .filter((payment) => payment.status === 'completed')
    .reduce((sum, payment) => sum + appliedCents(payment), 0);
}

async function emitSaleEvent(businessId, sale, event, extra = {}) {
  try {
    const { getIO } = require('../config/socket');
    getIO().to(`business_${businessId}`).emit(event, {
      saleId: sale._id,
      saleNumber: sale.saleNumber,
      totalAmount: sale.totalAmount,
      status: sale.status,
      locationId: sale.locationId,
      timestamp: new Date(),
      ...extra,
    });
  } catch (error) {
    // Realtime is best effort; the sale is already durable.
  }
}

/** Adds a signed cash movement to an open shift, once per reference. */
async function addSessionMovement({
  sessionId,
  type,
  direction,
  amount,
  method = 'cash',
  reason,
  reference,
  saleId,
  expenseId,
  user,
}) {
  if (!sessionId) return;
  const numeric = Number(amount);
  if (!Number.isFinite(numeric) || numeric <= 0) return;

  const filter = { _id: sessionId, status: 'open' };
  if (reference) filter['movements.reference'] = { $ne: reference };

  await PosSession.updateOne(filter, {
    $push: {
      movements: {
        movementId: crypto.randomUUID(),
        type,
        direction,
        amount: numeric,
        method,
        reason,
        reference,
        saleId,
        expenseId,
        userId: user?._id,
        userName: user?.name,
        at: new Date(),
      },
    },
  });
}

/** Writes revenue and cash effects for one completed payment (idempotent). */
async function postPaymentEffects(sale, payment) {
  if (!payment || payment.status !== 'completed') return;

  const reference = `pospay:${sale._id}:${payment.paymentId}`;
  const appliedAmount = fromCents(appliedCents(payment));
  if (appliedAmount <= 0) return;

  await recordLedgerEntry({
    businessId: sale.businessId,
    userId: sale.cashierId,
    type: 'income',
    amount: appliedAmount,
    description: `POS ${sale.saleNumber} — ${payment.method} payment`,
    category: 'pos_sale',
    reference,
    notes: `Sale ${sale.saleNumber}`,
    date: payment.paidAt || new Date(),
  });

  if (payment.method === 'cash') {
    await addSessionMovement({
      sessionId: sale.sessionId,
      type: 'sale',
      direction: 'in',
      amount: appliedCents(payment) / 100,
      method: 'cash',
      reason: `Sale ${sale.saleNumber}`,
      reference,
      saleId: sale._id,
      user: { _id: sale.cashierId, name: sale.cashierName },
    });
  }
}

async function syncOrder(sale, business) {
  if (business?.posSettings?.autoCreateOrder === false) return null;

  const code = (business.slug || business.subdomain || String(business._id).slice(-6))
    .replace(/[^a-z0-9]/gi, '')
    .toUpperCase()
    .slice(0, 10);
  const orderId = `${code}-${sale.saleNumber}`.toUpperCase().slice(0, 60);

  try {
    const existing = await Order.findOne({ orderId });
    if (existing) {
      await PosSale.updateOne({ _id: sale._id }, { $set: { orderId: existing._id } });
      return existing;
    }

    const order = await Order.create({
      businessId: sale.businessId,
      userId: sale.cashierId,
      orderId,
      customer: {
        name: sale.customerName || 'Walk-in customer',
        phone: sale.customerPhone,
      },
      date: sale.createdAt,
      total: sale.totalAmount,
      subtotal: sale.subtotal,
      taxAmount: sale.taxAmount,
      discountAmount: sale.discountAmount,
      status: 'Delivered',
      paymentStatus: 'Paid',
      paymentMethod: sale.payments.map((payment) => payment.method).join('+'),
      paidAt: new Date(),
      orderType: 'standard',
      priority: 'medium',
      notes: `POS sale ${sale.saleNumber}`,
      items: sale.items.map((item) => ({
        productId: item.productId,
        product: item.productId,
        name: item.name,
        quantity: item.quantity,
        price: item.unitPrice,
        total: item.lineTotal,
        variation: item.variationName,
        sku: item.sku,
      })),
      deliveryInfo: { method: 'pickup' },
    });

    await PosSale.updateOne({ _id: sale._id }, { $set: { orderId: order._id } });
    return order;
  } catch (error) {
    if (error.code === 11000) return Order.findOne({ orderId });
    console.error('POS order sync failed:', error.message);
    return null;
  }
}

async function finalizeSale(sale) {
  const claimed = await PosSale.findOneAndUpdate(
    { _id: sale._id, statsApplied: false },
    { $set: { statsApplied: true } },
    { new: true }
  );
  if (!claimed) return sale;

  if (claimed.customerId) {
    await Customer.updateOne(
      { _id: claimed.customerId, businessId: claimed.businessId },
      {
        $inc: { totalOrders: 1, totalSpent: claimed.totalAmount },
        $set: { lastPurchaseAt: new Date() },
      }
    );
  }

  const business = await Business.findById(claimed.businessId);
  if (business) await syncOrder(claimed, business);

  await recordPosAudit({
    businessId: claimed.businessId,
    userId: claimed.cashierId,
    action: 'pos_sale_completed',
    description: `Sale ${claimed.saleNumber} completed for ${claimed.currency} ${claimed.totalAmount}`,
    entityId: claimed._id,
    metadata: {
      saleNumber: claimed.saleNumber,
      totalAmount: claimed.totalAmount,
      methods: claimed.payments.map((payment) => payment.method),
      locationId: String(claimed.locationId || ''),
    },
  });

  await emitSaleEvent(claimed.businessId, claimed, 'pos_sale_completed');
  return claimed;
}

async function settleSale(saleId) {
  const sale = await PosSale.findById(saleId);
  if (!sale) return null;

  sale.paidAmount = fromCents(sumCompletedPayments(sale.payments));
  const paidCents = sumCompletedPayments(sale.payments);
  const totalCents = toCents(sale.totalAmount);

  if (
    paidCents >= totalCents &&
    ['awaiting_payment', 'processing'].includes(sale.status)
  ) {
    sale.status = 'completed';
  }

  await sale.save();

  if (sale.status === 'completed') {
    for (const payment of sale.payments) {
      await postPaymentEffects(sale, payment);
    }
    return finalizeSale(sale);
  }

  return sale;
}

/**
 * Creates a sale. Safe to retry: the same idempotency key always returns the
 * original sale, never a second stock deduction or second charge.
 */
async function createSale({ user, business, payload = {}, source = 'online', req }) {
  const settings = business.posSettings || {};
  if (settings.enabled === false) {
    throw httpError('POS is disabled for this business', 403, 'POS_DISABLED');
  }

  const context = await resolveContext({ user, business, payload });
  const permissions = getUserPermissions(user);
  const allowOverride = permissions.canOverridePosPrice === true;

  const resolvedItems = await resolveItems(business, payload.items, { allowOverride });

  const totals = computeSaleTotals({
    items: resolvedItems,
    taxRate: business.taxRate,
    taxEnabled: business.taxEnabled !== false,
    taxInclusive: settings.taxInclusive !== false,
    cartDiscountAmount: payload.discountAmount,
    cartDiscountPercent: payload.discountPercent,
  });

  const tender = normalizePayments(payload.payments, totals._cents.total);

  if (tender.payments.some((payment) => payment.method === 'mpesa')) {
    if (!mpesa.isConfigured()) {
      throw httpError(
        'M-Pesa is not configured for this deployment. Use cash, card or bank transfer.',
        503,
        'MPESA_NOT_CONFIGURED'
      );
    }
    // Fail before stock is touched if the callback cannot be reached.
    mpesa.resolveCallbackUrl();
  }

  let customer = null;
  if (payload.customerId) {
    customer = await Customer.findOne({ _id: payload.customerId, businessId: business._id });
    if (!customer) throw httpError('Customer not found', 404, 'CUSTOMER_NOT_FOUND');
  }

  const idempotencyKey = lintId(
    payload.idempotencyKey || req?.get?.('Idempotency-Key'),
    'sale'
  );

  const existing = await PosSale.findOne({ businessId: business._id, idempotencyKey });
  if (existing) {
    return { sale: existing, duplicate: true, mpesa: [] };
  }

  const saleNumber = await Business.nextPosNumber(business._id);
  const receiptNumber = await Business.nextReceiptNumber(business._id);

  // Allocate change out of the cash tenders so the sale records what was
  // actually earned, while receipts still show the tendered cash and change.
  const paymentsWithApplied = tender.payments.map((payment) => ({
    ...payment,
    appliedAmount: Number(payment.amount),
  }));
  let changeToAllocate = fromCents(tender.changeCents);
  for (let i = paymentsWithApplied.length - 1; i >= 0 && changeToAllocate > 0; i -= 1) {
    const payment = paymentsWithApplied[i];
    if (payment.method !== 'cash' || payment.status !== 'completed') continue;
    const take = Math.min(changeToAllocate, Number(payment.appliedAmount) || 0);
    payment.appliedAmount = Math.round((Number(payment.appliedAmount) - take) * 100) / 100;
    changeToAllocate = Math.round((changeToAllocate - take) * 100) / 100;
  }

  let sale;
  try {
    sale = await PosSale.create({
      businessId: business._id,
      locationId: context.location?._id,
      registerId: context.register?._id,
      sessionId: context.session?._id,
      saleNumber,
      receiptNumber,
      cashierId: user._id,
      cashierName: user.name,
      customerId: customer?._id,
      customerName: customer?.name,
      customerPhone: customer?.phone,
      walkIn: !customer,
      items: totals.items,
      subtotal: totals.subtotal,
      discountAmount: totals.discountAmount,
      taxRate: totals.taxRate,
      taxAmount: totals.taxAmount,
      totalAmount: totals.totalAmount,
      paidAmount: 0,
      changeAmount: 0,
      currency: business.currency || 'KES',
      payments: paymentsWithApplied,
      status: 'processing',
      idempotencyKey,
      offlineId: payload.offlineId ? String(payload.offlineId).slice(0, 128) : undefined,
      source: payload.source || source,
      clientCreatedAt: payload.clientCreatedAt ? new Date(payload.clientCreatedAt) : undefined,
      syncedAt: source === 'sync' ? new Date() : undefined,
      notes: payload.notes ? String(payload.notes).slice(0, 1000) : undefined,
    });
  } catch (error) {
    if (error.code === 11000) {
      const duplicate = await PosSale.findOne({ businessId: business._id, idempotencyKey });
      if (duplicate) return { sale: duplicate, duplicate: true, mpesa: [] };
    }
    throw error;
  }

  try {
    await deductForSale({
      businessId: business._id,
      locationId: sale.locationId,
      items: totals.items,
      saleId: sale._id,
      saleNumber,
      userId: user._id,
      allowNegative: false,
    });
  } catch (error) {
    sale.status = 'failed';
    sale.failureReason = error.message;
    await sale.save();
    error.saleId = sale._id;
    throw error;
  }

  // Push STK for every M-Pesa tender. A failed push is recorded per payment;
  // the sale stays open for another payment method or a retry.
  const mpesaAttempts = [];
  for (const payment of sale.payments) {
    if (payment.method !== 'mpesa') continue;
    try {
      const push = await mpesa.stkPush({
        phone: payment.phone,
        amount: payment.amount,
        accountReference: sale.saleNumber.slice(-12),
        description: `POS ${sale.saleNumber}`,
      });
      payment.status = 'pending';
      payment.provider = 'mpesa';
      payment.phone = push.phone;
      payment.reference = push.checkoutRequestId;
      payment.providerRequestId = push.checkoutRequestId;

      await PosPayment.findOneAndUpdate(
        { businessId: business._id, saleId: sale._id, paymentId: payment.paymentId },
        {
          $set: {
            amount: payment.amount,
            phone: push.phone,
            status: 'pending',
            merchantRequestId: push.merchantRequestId,
            checkoutRequestId: push.checkoutRequestId,
            accountReference: sale.saleNumber.slice(-12),
            transactionDesc: `POS ${sale.saleNumber}`,
            initiatedBy: user._id,
            resultCode: undefined,
            resultDesc: undefined,
            mpesaReceiptNumber: undefined,
          },
          $setOnInsert: {
            businessId: business._id,
            saleId: sale._id,
            paymentId: payment.paymentId,
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );

      mpesaAttempts.push({
        paymentId: payment.paymentId,
        status: 'pending',
        checkoutRequestId: push.checkoutRequestId,
        message: push.customerMessage || 'Check the phone for the M-Pesa prompt',
      });

      await recordPosAudit({
        businessId: business._id,
        userId: user._id,
        action: 'pos_payment_initiated',
        description: `M-Pesa STK push sent for ${sale.saleNumber}`,
        entityId: sale._id,
        metadata: { paymentId: payment.paymentId, amount: payment.amount },
        req,
      });
    } catch (error) {
      payment.status = 'failed';
      payment.provider = 'mpesa';
      payment.reference = error.code || 'STK_FAILED';

      await PosPayment.findOneAndUpdate(
        { businessId: business._id, saleId: sale._id, paymentId: payment.paymentId },
        {
          $set: {
            amount: payment.amount,
            phone: mpesa.normalizePhone(payment.phone) || payment.phone,
            status: 'failed',
            resultDesc: error.message,
            initiatedBy: user._id,
          },
          $setOnInsert: {
            businessId: business._id,
            saleId: sale._id,
            paymentId: payment.paymentId,
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );

      mpesaAttempts.push({
        paymentId: payment.paymentId,
        status: 'failed',
        error: error.message,
        code: error.code,
      });
    }
  }

  sale.paidAmount = fromCents(sumCompletedPayments(sale.payments));
  const paidCents = sumCompletedPayments(sale.payments);
  const totalCents = totals._cents.total;

  if (paidCents >= totalCents) {
    sale.status = 'completed';
    sale.changeAmount = fromCents(tender.changeCents);
    sale.payments.forEach((payment) => {
      if (payment.status === 'completed' && !payment.paidAt) payment.paidAt = new Date();
    });
  } else {
    sale.status = 'awaiting_payment';
    sale.changeAmount = 0;
  }

  await sale.save();

  for (const payment of sale.payments) {
    await postPaymentEffects(sale, payment);
  }

  if (sale.status === 'completed') {
    await finalizeSale(sale);
  } else {
    await recordPosAudit({
      businessId: business._id,
      userId: user._id,
      action: 'pos_payment_initiated',
      description: `Sale ${sale.saleNumber} awaiting payment`,
      entityId: sale._id,
      metadata: {
        saleNumber: sale.saleNumber,
        totalAmount: sale.totalAmount,
        methods: sale.payments.map((payment) => payment.method),
      },
      req,
    });
    await emitSaleEvent(business._id, sale, 'pos_sale_created', {
      awaitingPayment: true,
    });
  }

  return { sale, duplicate: false, mpesa: mpesaAttempts };
}

/** Re-sends an STK request for an unpaid M-Pesa tender. */
async function startMpesaPayment({ saleId, paymentId, business, user, req }) {
  const sale = await PosSale.findOne({ _id: saleId, businessId: business._id });
  if (!sale) throw httpError('Sale not found', 404, 'SALE_NOT_FOUND');
  if (!['awaiting_payment', 'processing'].includes(sale.status)) {
    throw httpError('This sale no longer needs a payment', 409, 'SALE_SETTLED');
  }

  const payment = paymentId
    ? sale.payments.find((row) => row.paymentId === paymentId)
    : sale.payments.find((row) => row.method === 'mpesa' && row.status !== 'completed');

  if (!payment) throw httpError('No M-Pesa payment is waiting on this sale', 404);
  if (!payment.phone) throw httpError('A phone number is required for M-Pesa', 400);

  const push = await mpesa.stkPush({
    phone: payment.phone,
    amount: payment.amount,
    accountReference: sale.saleNumber.slice(-12),
    description: `POS ${sale.saleNumber}`,
  });

  payment.status = 'pending';
  payment.provider = 'mpesa';
  payment.phone = push.phone;
  payment.reference = push.checkoutRequestId;
  payment.providerRequestId = push.checkoutRequestId;
  await sale.save();

  await PosPayment.findOneAndUpdate(
    { businessId: business._id, saleId: sale._id, paymentId: payment.paymentId },
    {
      $set: {
        amount: payment.amount,
        phone: push.phone,
        status: 'pending',
        merchantRequestId: push.merchantRequestId,
        checkoutRequestId: push.checkoutRequestId,
        initiatedBy: user._id,
      },
      $setOnInsert: {
        businessId: business._id,
        saleId: sale._id,
        paymentId: payment.paymentId,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  await recordPosAudit({
    businessId: business._id,
    userId: user._id,
    action: 'pos_payment_initiated',
    description: `M-Pesa STK retry for ${sale.saleNumber}`,
    entityId: sale._id,
    metadata: { paymentId: payment.paymentId, amount: payment.amount },
    req,
  });

  return { sale, payment, checkoutRequestId: push.checkoutRequestId, message: push.customerMessage };
}

/**
 * Applies a Safaricom STK callback. Idempotent: a repeated callback returns
 * success without changing balances or writing a second ledger row.
 */
async function applyMpesaCallback(body) {
  const callback = body?.Body?.stkCallback;
  if (!callback?.CheckoutRequestID) {
    throw httpError('Invalid M-Pesa callback payload', 400, 'INVALID_CALLBACK');
  }

  const payment = await PosPayment.findOne({ checkoutRequestId: callback.CheckoutRequestID });
  if (!payment) {
    console.warn('M-Pesa callback for unknown CheckoutRequestID:', callback.CheckoutRequestID);
    return { matched: false, accepted: true };
  }
  if (payment.status === 'success') {
    return { matched: true, accepted: true, alreadySettled: true };
  }

  const metadataItems = callback.CallbackMetadata?.Item || [];
  const itemValue = (name) => metadataItems.find((item) => item.Name === name)?.Value;
  const resultCode = Number(callback.ResultCode);
  const receipt = itemValue('MpesaReceiptNumber');
  const paidAmount = Number(itemValue('Amount'));

  payment.resultCode = resultCode;
  payment.resultDesc = callback.ResultDesc;
  payment.rawCallback = callback;
  payment.verifiedAt = new Date();

  if (resultCode === 0) {
    if (Number.isFinite(paidAmount) && Math.abs(paidAmount - Number(payment.amount)) > 0.01) {
      payment.status = 'failed';
      payment.reconciliationNote = `Amount mismatch: expected ${payment.amount}, received ${paidAmount}`;
      await payment.save();
      return { matched: true, accepted: true, amountMismatch: true };
    }

    payment.status = 'success';
    payment.mpesaReceiptNumber = receipt;
    await payment.save();

    const sale = await PosSale.findOne({ _id: payment.saleId, businessId: payment.businessId });
    if (!sale) return { matched: true, accepted: true };

    const embedded = sale.payments.find((row) => row.paymentId === payment.paymentId);
    if (embedded) {
      embedded.status = 'completed';
      embedded.receiptNumber = receipt;
      embedded.reference = receipt;
      embedded.paidAt = new Date();
      embedded.provider = 'mpesa';
      await sale.save();
      await postPaymentEffects(sale, embedded);
    }

    const settled = await settleSale(sale._id);

    await recordPosAudit({
      businessId: payment.businessId,
      userId: payment.initiatedBy,
      action: 'pos_payment_received',
      description: `M-Pesa ${receipt || ''} received for ${sale.saleNumber}`.trim(),
      entityId: sale._id,
      metadata: { paymentId: payment.paymentId, amount: payment.amount, receipt },
    });

    await emitSaleEvent(payment.businessId, settled || sale, 'pos_payment_received', {
      method: 'mpesa',
      receipt,
    });

    return { matched: true, accepted: true, sale: settled };
  }

  payment.status = resultCode === 1032 ? 'cancelled' : 'failed';
  await payment.save();

  const sale = await PosSale.findOne({ _id: payment.saleId, businessId: payment.businessId });
  if (sale) {
    const embedded = sale.payments.find((row) => row.paymentId === payment.paymentId);
    if (embedded && embedded.status === 'pending') {
      embedded.status = 'failed';
      embedded.reference = `MPESA_${resultCode}`;
      await sale.save();
    }
    await recordPosAudit({
      businessId: payment.businessId,
      userId: payment.initiatedBy,
      action: 'pos_payment_failed',
      description: `M-Pesa payment failed for ${sale.saleNumber}: ${callback.ResultDesc || resultCode}`,
      entityId: sale._id,
      metadata: { paymentId: payment.paymentId, resultCode },
    });
    await emitSaleEvent(payment.businessId, sale, 'pos_payment_failed', {
      reason: callback.ResultDesc,
    });
  }

  return { matched: true, accepted: true, failed: true };
}

/**
 * Reconciles a lost callback by asking Daraja for the final state.
 */
async function reconcileMpesaPayment({ paymentId, businessId, user, req }) {
  const payment = await PosPayment.findOne({ _id: paymentId, businessId });
  if (!payment) throw httpError('Payment not found', 404, 'PAYMENT_NOT_FOUND');
  if (payment.status === 'success') return { payment, changed: false };

  if (!payment.checkoutRequestId) {
    throw httpError('This payment has no M-Pesa request to reconcile', 400);
  }

  const result = await mpesa.queryStatus(payment.checkoutRequestId);
  payment.reconciledAt = new Date();
  payment.resultCode = result.resultCode;
  payment.resultDesc = result.resultDesc;

  if (result.resultCode === 0) {
    payment.status = 'success';
    payment.reconciliationNote = 'Confirmed by Daraja STK query; no callback was received';
  } else {
    payment.status = result.resultCode === 1032 ? 'cancelled' : 'failed';
    payment.reconciliationNote = `Daraja reports: ${result.resultDesc || result.resultCode}`;
  }
  await payment.save();

  if (payment.status === 'success') {
    const sale = await PosSale.findOne({ _id: payment.saleId, businessId });
    if (sale) {
      const embedded = sale.payments.find((row) => row.paymentId === payment.paymentId);
      if (embedded) {
        embedded.status = 'completed';
        embedded.reference = payment.mpesaReceiptNumber || `VERIFIED-${payment.checkoutRequestId}`;
        embedded.paidAt = new Date();
      }
      await sale.save();
      if (embedded) await postPaymentEffects(sale, embedded);
      await settleSale(sale._id);
    }
  }

  await recordPosAudit({
    businessId,
    userId: user?._id,
    action: payment.status === 'success' ? 'pos_payment_received' : 'pos_payment_failed',
    description: `M-Pesa reconciliation ${payment.status} for payment ${payment.paymentId}`,
    entityId: payment.saleId,
    metadata: { paymentId: String(payment._id), resultCode: result.resultCode },
    req,
  });

  return { payment, changed: true };
}

async function voidSale({ saleId, business, user, reason, req }) {
  const sale = await PosSale.findOne({ _id: saleId, businessId: business._id });
  if (!sale) throw httpError('Sale not found', 404, 'SALE_NOT_FOUND');
  if (sale.status === 'voided') return sale;
  if (!['completed', 'partially_refunded', 'awaiting_payment'].includes(sale.status)) {
    throw httpError('This sale cannot be voided', 409, 'SALE_NOT_VOIDABLE');
  }
  if (sale.refundedAmount > 0) {
    throw httpError('A refunded sale cannot be voided. Use a refund instead.', 409);
  }
  const pendingMpesa = sale.payments.some((payment) => payment.status === 'pending');
  if (pendingMpesa) {
    throw httpError(
      'Wait for the pending M-Pesa payment to finish before voiding this sale',
      409,
      'PAYMENT_PENDING'
    );
  }

  if (!sale.stockRestored) {
    sale.stockRestored = true;
    await restoreForSale({
      businessId: sale.businessId,
      locationId: sale.locationId,
      items: sale.items,
      saleId: sale._id,
      saleNumber: sale.saleNumber,
      userId: user._id,
      type: 'void',
      note: reason || 'Sale voided',
    });
  }

  if (toCents(sale.paidAmount) > 0) {
    await recordLedgerEntry({
      businessId: sale.businessId,
      userId: user._id,
      type: 'expense',
      amount: sale.paidAmount,
      description: `POS void ${sale.saleNumber}`,
      category: 'pos_void',
      reference: `posvoid:${sale._id}`,
      notes: reason || 'Sale voided',
    });
  }

  const cashPaid = sale.payments
    .filter((payment) => payment.status === 'completed' && payment.method === 'cash')
    .reduce((sum, payment) => sum + fromCents(appliedCents(payment)), 0);

  if (cashPaid > 0) {
    await addSessionMovement({
      sessionId: sale.sessionId,
      type: 'refund',
      direction: 'out',
      amount: cashPaid,
      method: 'cash',
      reason: `Void ${sale.saleNumber}`,
      reference: `posvoid:${sale._id}`,
      saleId: sale._id,
      user,
    });
  }

  sale.status = 'voided';
  sale.voidedAt = new Date();
  sale.voidedBy = user._id;
  sale.voidReason = reason ? String(reason).slice(0, 500) : 'Voided';
  await sale.save();

  await recordPosAudit({
    businessId: sale.businessId,
    userId: user._id,
    action: 'pos_sale_voided',
    description: `Sale ${sale.saleNumber} voided`,
    entityId: sale._id,
    riskLevel: 'high',
    metadata: { saleNumber: sale.saleNumber, amount: sale.paidAmount, reason },
    req,
  });

  await emitSaleEvent(sale.businessId, sale, 'pos_sale_voided');
  return sale;
}

async function refundSale({ saleId, business, user, payload = {}, req }) {
  const sale = await PosSale.findOne({ _id: saleId, businessId: business._id });
  if (!sale) throw httpError('Sale not found', 404, 'SALE_NOT_FOUND');
  if (!['completed', 'partially_refunded'].includes(sale.status)) {
    throw httpError('Only a completed sale can be refunded', 409, 'SALE_NOT_REFUNDABLE');
  }

  const remainingCents = toCents(sale.paidAmount) - toCents(sale.refundedAmount);
  if (remainingCents <= 0) throw httpError('This sale is fully refunded', 409);

  const previouslyRefunded = new Map();
  sale.refunds.forEach((refund) => {
    (refund.items || []).forEach((item) => {
      const key = `${item.productId || 'custom'}:${item.variationName || ''}`;
      previouslyRefunded.set(key, (previouslyRefunded.get(key) || 0) + Number(item.quantity || 0));
    });
  });

  const requestedItems = Array.isArray(payload.items) ? payload.items : [];
  const refundItems = [];
  let computedCents = 0;

  for (const requested of requestedItems) {
    const quantity = Number(requested.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw httpError('Refund quantities must be greater than zero');
    }
    const saleItem = sale.items.find(
      (item) =>
        String(item.productId) === String(requested.productId) &&
        String(item.variationName || '') === String(requested.variationName || '')
    );
    if (!saleItem) throw httpError('That item is not part of this sale', 400);

    const key = `${saleItem.productId || 'custom'}:${saleItem.variationName || ''}`;
    const already = previouslyRefunded.get(key) || 0;
    if (already + quantity > Number(saleItem.quantity)) {
      throw httpError(`${saleItem.name}: refund quantity exceeds what was sold`, 400);
    }

    const lineCents = Math.round(toCents(saleItem.unitPrice) * quantity);
    computedCents += lineCents;
    refundItems.push({
      productId: saleItem.productId,
      variationName: saleItem.variationName,
      quantity,
      unitPrice: saleItem.unitPrice,
      trackInventory: saleItem.trackInventory,
      variationId: saleItem.variationId,
      name: saleItem.name,
    });
  }

  let amountCents;
  if (payload.amount !== undefined && payload.amount !== null && payload.amount !== '') {
    amountCents = toCents(payload.amount);
  } else if (refundItems.length > 0) {
    amountCents = computedCents;
  } else {
    throw httpError('Provide a refund amount or the items being returned');
  }

  if (amountCents <= 0) throw httpError('Refund amount must be greater than zero');
  if (amountCents > remainingCents) {
    throw httpError(
      `Refund exceeds the refundable balance of ${fromCents(remainingCents).toFixed(2)}`,
      400
    );
  }

  const method = String(payload.method || 'cash').toLowerCase();
  if (!['cash', 'mpesa', 'card', 'bank', 'other'].includes(method)) {
    throw httpError('Unsupported refund method');
  }

  const refundId = crypto.randomUUID();
  const restock = payload.restock !== false && refundItems.length > 0;

  // Optimistic guard: two refunds cannot both consume the same balance.
  const updated = await PosSale.findOneAndUpdate(
    { _id: sale._id, businessId: business._id, refundedAmount: sale.refundedAmount },
    {
      $push: {
        refunds: {
          refundId,
          amount: fromCents(amountCents),
          reason: payload.reason ? String(payload.reason).slice(0, 500) : 'Refund',
          method,
          items: refundItems.map(({ trackInventory, variationId, name, ...rest }) => rest),
          restocked: restock,
          userId: user._id,
          createdAt: new Date(),
        },
      },
      $inc: { refundedAmount: fromCents(amountCents) },
    },
    { new: true }
  );

  if (!updated) {
    throw httpError('The refundable balance changed. Reload the sale and try again.', 409);
  }

  if (restock) {
    await restoreForSale({
      businessId: sale.businessId,
      locationId: sale.locationId,
      items: refundItems,
      saleId: sale._id,
      saleNumber: sale.saleNumber,
      userId: user._id,
      type: 'refund',
      note: payload.reason || 'Refund',
    });
  }

  await recordLedgerEntry({
    businessId: sale.businessId,
    userId: user._id,
    type: 'expense',
    amount: fromCents(amountCents),
    description: `POS refund ${sale.saleNumber}`,
    category: 'pos_refund',
    reference: `posrefund:${refundId}`,
    notes: payload.reason || 'Refund',
  });

  if (method === 'cash') {
    await addSessionMovement({
      sessionId: sale.sessionId,
      type: 'refund',
      direction: 'out',
      amount: fromCents(amountCents),
      method: 'cash',
      reason: payload.reason || `Refund ${sale.saleNumber}`,
      reference: `posrefund:${refundId}`,
      saleId: sale._id,
      user,
    });
  }

  const fullyRefunded = toCents(updated.refundedAmount) >= toCents(updated.paidAmount);
  updated.status = fullyRefunded ? 'refunded' : 'partially_refunded';
  await updated.save();

  await recordPosAudit({
    businessId: sale.businessId,
    userId: user._id,
    action: 'pos_sale_refunded',
    description: `Refund ${fromCents(amountCents).toFixed(2)} on ${sale.saleNumber}`,
    entityId: sale._id,
    riskLevel: 'high',
    metadata: {
      saleNumber: sale.saleNumber,
      amount: fromCents(amountCents),
      method,
      restock,
      reason: payload.reason,
    },
    req,
  });

  await emitSaleEvent(sale.businessId, updated, 'pos_sale_refunded', {
    amount: fromCents(amountCents),
  });

  return updated;
}

/** Builds the canonical receipt payload used by JSON, HTML and PDF output. */
async function buildReceipt(sale, business, location) {
  const settings = business.posSettings || {};
  return {
    business: {
      name: business.name,
      address: [business.address, business.city].filter(Boolean).join(', '),
      phone: business.phone,
      email: business.email,
      kraPin: business.kraPin,
      currency: sale.currency || business.currency,
      taxLabel: business.taxLabel || 'VAT',
      logoUrl: business.logoUrl,
      receiptHeader: settings.receiptHeader,
      receiptFooter: settings.receiptFooter,
      showLogo: settings.showLogoOnReceipt !== false,
    },
    location: location
      ? { name: location.name, address: location.address, city: location.city, phone: location.phone }
      : null,
    sale: {
      _id: sale._id,
      saleNumber: sale.saleNumber,
      receiptNumber: sale.receiptNumber,
      createdAt: sale.createdAt,
      cashierName: sale.cashierName,
      customerName: sale.customerName || 'Walk-in customer',
      customerPhone: sale.customerPhone,
      walkIn: sale.walkIn,
      status: sale.status,
      currency: sale.currency,
      notes: sale.notes,
    },
    items: sale.items.map((item) => ({
      name: item.name,
      variationName: item.variationName,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discountAmount: item.discountAmount,
      taxAmount: item.taxAmount,
      lineTotal: item.lineTotal,
    })),
    totals: {
      subtotal: sale.subtotal,
      discountAmount: sale.discountAmount,
      taxRate: sale.taxRate,
      taxAmount: sale.taxAmount,
      totalAmount: sale.totalAmount,
      paidAmount: sale.paidAmount,
      changeAmount: sale.changeAmount,
      refundedAmount: sale.refundedAmount,
    },
    payments: sale.payments.map((payment) => ({
      method: payment.method,
      amount: payment.amount,
      status: payment.status,
      reference: payment.receiptNumber || payment.reference,
      phone: payment.phone,
    })),
    refunds: sale.refunds.map((refund) => ({
      refundId: refund.refundId,
      amount: refund.amount,
      method: refund.method,
      createdAt: refund.createdAt,
      reason: refund.reason,
    })),
  };
}

/** Recomputes a shift's cash position and payment mix from source records. */
async function computeSessionSummary(session) {
  const sales = await PosSale.find({
    businessId: session.businessId,
    sessionId: session._id,
    status: { $in: ['completed', 'partially_refunded', 'refunded', 'awaiting_payment'] },
  }).lean();

  const settled = sales.filter((sale) =>
    ['completed', 'partially_refunded', 'refunded'].includes(sale.status)
  );

  const methods = { cash: 0, mpesa: 0, card: 0, bank: 0, other: 0 };
  let grossSales = 0;
  let tax = 0;
  let refunds = 0;

  settled.forEach((sale) => {
    grossSales += Number(sale.totalAmount) || 0;
    tax += Number(sale.taxAmount) || 0;
    refunds += Number(sale.refundedAmount) || 0;
    (sale.payments || []).forEach((payment) => {
      if (payment.status !== 'completed') return;
      if (methods[payment.method] !== undefined) {
        const applied = payment.appliedAmount !== undefined && payment.appliedAmount !== null
          ? payment.appliedAmount
          : payment.amount;
        methods[payment.method] += Number(applied) || 0;
      }
    });
  });

  const awaiting = sales
    .filter((sale) => sale.status === 'awaiting_payment')
    .reduce((sum, sale) => sum + (Number(sale.totalAmount) || 0), 0);

  const movements = session.movements || [];
  const round = (value) => Math.round(value * 100) / 100;
  const cashIn = movements
    .filter((movement) => movement.direction === 'in')
    .reduce((sum, movement) => sum + Number(movement.amount || 0), 0);
  const cashOut = movements
    .filter((movement) => movement.direction === 'out')
    .reduce((sum, movement) => sum + Number(movement.amount || 0), 0);
  const expectedCash = round(Number(session.openingFloat || 0) + cashIn - cashOut);

  return {
    expectedCash,
    cashIn: round(cashIn),
    cashOut: round(cashOut),
    openingFloat: round(Number(session.openingFloat || 0)),
    grossSales: round(grossSales),
    netSales: round(grossSales - refunds),
    tax: round(tax),
    refunds: round(refunds),
    awaitingPayment: round(awaiting),
    salesCount: settled.length,
    awaitingCount: sales.filter((sale) => sale.status === 'awaiting_payment').length,
    methods: {
      cash: round(methods.cash),
      mpesa: round(methods.mpesa),
      card: round(methods.card),
      bank: round(methods.bank),
      other: round(methods.other),
    },
    movements,
  };
}

module.exports = {
  assertLocationAccess,
  resolveContext,
  createSale,
  startMpesaPayment,
  applyMpesaCallback,
  reconcileMpesaPayment,
  settleSale,
  voidSale,
  refundSale,
  buildReceipt,
  computeSessionSummary,
  addSessionMovement,
  postPaymentEffects,
};
