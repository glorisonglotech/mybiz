const Invoice = require('../models/invoice');
const Business = require('../models/business');
const { computeInvoiceTotals, applyPayment, roundMoney } = require('../services/invoiceMath');
const { recordLedgerEntry } = require('../services/financialLedger');

/**
 * Invoice endpoints.
 *
 * Rules enforced here (never in the browser):
 *  - tenant scope comes from req.businessId
 *  - totals are recomputed from line items on the server
 *  - invoice numbers are allocated atomically per business
 *  - payments are validated, recorded and mirrored into the ledger once
 *  - documents with money against them are voided, not deleted
 */

const handleError = (res, error, fallback = 'Invoice request failed') => {
  const status = error.status || (error.name === 'ValidationError' ? 400 : 500);
  if (status >= 500) console.error('Invoice error:', error);
  res.status(status).json({ error: error.message || fallback });
};

const parseDate = (value, label) => {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    const error = new Error(`${label} is not a valid date`);
    error.status = 400;
    throw error;
  }
  return date;
};

const serialize = (invoice) => ({
  _id: invoice._id,
  id: invoice._id,
  invoiceNumber: invoice.invoiceNumber,
  customerName: invoice.customerName,
  clientEmail: invoice.clientEmail,
  customerPhone: invoice.customerPhone,
  items: invoice.items,
  subtotal: invoice.subtotal,
  discountAmount: invoice.discountAmount,
  taxRate: invoice.taxRate,
  taxAmount: invoice.taxAmount,
  totalAmount: invoice.totalAmount,
  total: invoice.totalAmount,
  amountPaid: invoice.amountPaid,
  balanceDue: invoice.balanceDue,
  currency: invoice.currency,
  paymentStatus: invoice.paymentStatus,
  issuedDate: invoice.issuedDate,
  dueDate: invoice.dueDate,
  notes: invoice.notes,
  payments: invoice.payments,
  createdAt: invoice.createdAt,
  updatedAt: invoice.updatedAt,
});

exports.createInvoice = async (req, res) => {
  try {
    const { customerName, clientEmail, customerPhone, items, notes } = req.body;

    if (!req.businessId) {
      return res.status(403).json({ error: 'Business account not resolved' });
    }
    const name = String(customerName || '').trim();
    if (!name) return res.status(400).json({ error: 'Customer name is required' });

    // Backwards compatibility: older clients send a flat amount instead of
    // line items. Convert it into a single line item so totals are still
    // computed server side.
    const incomingItems = Array.isArray(items) && items.length > 0
      ? items
      : req.body.totalAmount || req.body.amount
        ? [{
            description: String(req.body.description || 'Invoice total').trim(),
            quantity: 1,
            unitPrice: Number(req.body.totalAmount ?? req.body.amount),
          }]
        : items;

    const business = req.business || (await Business.findById(req.businessId));
    const totals = computeInvoiceTotals(incomingItems, {
      taxRate: req.body.taxRate !== undefined ? req.body.taxRate : business.taxRate,
      taxEnabled: req.body.taxEnabled !== undefined ? req.body.taxEnabled : business.taxEnabled,
      discountAmount: req.body.discountAmount,
    });

    const invoiceNumber = req.body.invoiceNumber
      ? String(req.body.invoiceNumber).trim()
      : await Business.nextInvoiceNumber(req.businessId);
    if (!invoiceNumber) {
      return res.status(500).json({ error: 'Could not allocate an invoice number' });
    }

    const issuedDate = parseDate(req.body.issuedDate, 'Issue date') || new Date();
    const dueDate = parseDate(req.body.dueDate, 'Due date');

    const invoice = await Invoice.create({
      businessId: req.businessId,
      userId: req.user._id,
      invoiceNumber,
      customerName: name,
      clientEmail: clientEmail ? String(clientEmail).trim().toLowerCase() : undefined,
      customerPhone,
      items: totals.items,
      subtotal: totals.subtotal,
      discountAmount: totals.discountAmount,
      taxRate: totals.taxRate,
      taxAmount: totals.taxAmount,
      totalAmount: totals.totalAmount,
      amountPaid: 0,
      balanceDue: totals.totalAmount,
      currency: business.currency || 'KES',
      paymentStatus: 'unpaid',
      issuedDate,
      dueDate: dueDate || new Date(issuedDate.getTime() + 30 * 24 * 60 * 60 * 1000),
      notes,
    });

    res.status(201).json({ message: 'Invoice created successfully', invoice: serialize(invoice) });
  } catch (error) {
    handleError(res, error, 'Could not create invoice');
  }
};

exports.getAllInvoices = async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);

    const filter = { businessId: req.businessId };
    if (req.query.status) filter.paymentStatus = req.query.status;
    if (req.query.search) {
      const term = String(req.query.search).trim();
      if (term) {
        filter.$or = [
          { customerName: new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
          { invoiceNumber: new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
        ];
      }
    }

    const [invoices, total] = await Promise.all([
      Invoice.find(filter).sort({ issuedDate: -1 }).skip((page - 1) * limit).limit(limit),
      Invoice.countDocuments(filter),
    ]);

    res.set('X-Total-Count', String(total));
    res.json(invoices.map(serialize));
  } catch (error) {
    handleError(res, error, 'Could not load invoices');
  }
};

exports.getInvoiceById = async (req, res) => {
  try {
    const invoice = await Invoice.findOne({ _id: req.params.id, businessId: req.businessId });
    if (!invoice) return res.status(404).json({ error: 'Invoice not found' });
    res.json(serialize(invoice));
  } catch (error) {
    handleError(res, error, 'Could not load invoice');
  }
};

exports.updateInvoice = async (req, res) => {
  try {
    const invoice = await Invoice.findOne({ _id: req.params.id, businessId: req.businessId });
    if (!invoice) return res.status(404).json({ error: 'Invoice not found' });

    if (invoice.paymentStatus === 'paid') {
      return res.status(409).json({
        error: 'A paid invoice cannot be edited. Record a reversal or issue a credit note instead.',
      });
    }

    const business = req.business || (await Business.findById(req.businessId));

    if (req.body.customerName !== undefined) {
      const name = String(req.body.customerName).trim();
      if (!name) return res.status(400).json({ error: 'Customer name is required' });
      invoice.customerName = name;
    }
    if (req.body.clientEmail !== undefined) {
      invoice.clientEmail = String(req.body.clientEmail).trim().toLowerCase();
    }
    if (req.body.customerPhone !== undefined) invoice.customerPhone = req.body.customerPhone;
    if (req.body.notes !== undefined) invoice.notes = req.body.notes;
    if (req.body.dueDate !== undefined) invoice.dueDate = parseDate(req.body.dueDate, 'Due date');

    // Recompute totals whenever anything that affects pricing changes.
    const pricingChanged =
      req.body.items !== undefined ||
      req.body.taxRate !== undefined ||
      req.body.discountAmount !== undefined ||
      req.body.taxEnabled !== undefined;

    if (pricingChanged) {
      const totals = computeInvoiceTotals(req.body.items ?? invoice.items, {
        taxRate: req.body.taxRate !== undefined ? req.body.taxRate : invoice.taxRate,
        taxEnabled: req.body.taxEnabled !== undefined ? req.body.taxEnabled : business.taxEnabled,
        discountAmount:
          req.body.discountAmount !== undefined ? req.body.discountAmount : invoice.discountAmount,
      });

      if (roundMoney(invoice.amountPaid) > roundMoney(totals.totalAmount)) {
        return res.status(409).json({
          error: 'The new total is lower than the amount already paid on this invoice.',
        });
      }

      invoice.items = totals.items;
      invoice.subtotal = totals.subtotal;
      invoice.discountAmount = totals.discountAmount;
      invoice.taxRate = totals.taxRate;
      invoice.taxAmount = totals.taxAmount;
      invoice.totalAmount = totals.totalAmount;
      invoice.balanceDue = roundMoney(totals.totalAmount - invoice.amountPaid);
      invoice.paymentStatus = invoice.amountPaid >= totals.totalAmount ? 'paid' : invoice.amountPaid > 0 ? 'partial' : 'unpaid';
    }

    await invoice.save();
    res.json({ message: 'Invoice updated successfully', invoice: serialize(invoice) });
  } catch (error) {
    handleError(res, error, 'Could not update invoice');
  }
};

/**
 * Records a payment. `reference` makes the call idempotent: retrying the same
 * M-Pesa receipt or manual receipt number cannot double count revenue.
 */
exports.recordPayment = async (req, res) => {
  try {
    const invoice = await Invoice.findOne({ _id: req.params.id, businessId: req.businessId });
    if (!invoice) return res.status(404).json({ error: 'Invoice not found' });

    if (invoice.paymentStatus === 'void') {
      return res.status(409).json({ error: 'Cannot record a payment against a void invoice' });
    }

    const reference = req.body.reference ? String(req.body.reference).trim() : undefined;
    const existingReferences = (invoice.payments || [])
      .map((payment) => payment.reference)
      .filter(Boolean);

    const result = applyPayment({
      totalAmount: invoice.totalAmount,
      amountPaid: invoice.amountPaid,
      amount: req.body.amount,
      reference,
      existingReferences,
    });

    invoice.payments.push({
      amount: roundMoney(req.body.amount),
      method: req.body.method || 'manual',
      reference,
      receivedAt: parseDate(req.body.receivedAt, 'Payment date') || new Date(),
      recordedBy: req.user._id,
    });
    invoice.amountPaid = result.amountPaid;
    invoice.balanceDue = result.balanceDue;
    invoice.paymentStatus = result.paymentStatus;
    await invoice.save();

    // Mirror into the ledger exactly once per (invoice, reference).
    await recordLedgerEntry({
      businessId: req.businessId,
      userId: req.user._id,
      type: 'income',
      amount: roundMoney(req.body.amount),
      description: `Payment received from ${invoice.customerName}`,
      category: 'sales',
      reference: reference
        ? `${invoice.invoiceNumber}:${reference}`
        : `${invoice.invoiceNumber}:${invoice.payments.length}`,
      notes: `Invoice ${invoice.invoiceNumber}`,
    });

    res.json({ message: 'Payment recorded successfully', invoice: serialize(invoice) });
  } catch (error) {
    handleError(res, error, 'Could not record payment');
  }
};

/**
 * Legacy convenience endpoint: settles the remaining balance in one call.
 * Delegates to recordPayment so all validation and ledger rules still apply.
 */
exports.markInvoiceAsPaid = async (req, res) => {
  try {
    const invoice = await Invoice.findOne({ _id: req.params.id, businessId: req.businessId });
    if (!invoice) return res.status(404).json({ error: 'Invoice not found' });
    if (invoice.balanceDue <= 0) {
      return res.json({ message: 'Invoice is already paid', invoice: serialize(invoice) });
    }
    req.body = {
      ...req.body,
      amount: invoice.balanceDue,
      method: req.body?.method || 'manual',
      reference: req.body?.reference,
    };
    return exports.recordPayment(req, res);
  } catch (error) {
    handleError(res, error, 'Could not mark invoice as paid');
  }
};

exports.deleteInvoice = async (req, res) => {
  try {
    const invoice = await Invoice.findOne({ _id: req.params.id, businessId: req.businessId });
    if (!invoice) return res.status(404).json({ error: 'Invoice not found' });

    // Financial history is never silently destroyed.
    if (roundMoney(invoice.amountPaid) > 0) {
      return res.status(409).json({
        error: 'Invoices with recorded payments cannot be deleted. Void the invoice instead.',
      });
    }

    await invoice.deleteOne();
    res.json({ message: 'Invoice deleted successfully' });
  } catch (error) {
    handleError(res, error, 'Could not delete invoice');
  }
};

exports.serialize = serialize;
