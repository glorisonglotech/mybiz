/**
 * Invoice money mathematics — pure functions, no database or framework access.
 *
 * All monetary values are handled in integer cents internally so that
 * floating point drift cannot corrupt invoices, receipts or reports.
 * Public values are returned in the business currency, rounded to 2 decimals
 * with half-up rounding (the convention used on Kenyan invoices).
 */

const MAX_ITEMS = 200;
const MAX_MONEY = 1_000_000_000; // 1 billion KES, guards against absurd input

function toCents(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

function fromCents(cents) {
  return Math.round(cents) / 100;
}

/** Round a money amount half-up to 2 decimals. */
function roundMoney(value) {
  return fromCents(toCents(value));
}

/**
 * Normalizes inbound line items into a trusted shape.
 * Throws a ValidationError-shaped object on invalid input so controllers can
 * return HTTP 400 instead of persisting corrupt financial records.
 */
function normalizeItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw validationError('Invoice must have at least one line item');
  }
  if (rawItems.length > MAX_ITEMS) {
    throw validationError(`Invoice cannot have more than ${MAX_ITEMS} line items`);
  }

  return rawItems.map((item, index) => {
    if (!item || typeof item !== 'object') {
      throw validationError(`Line item ${index + 1} is invalid`);
    }
    const description = String(item.description ?? item.name ?? '').trim();
    if (!description) {
      throw validationError(`Line item ${index + 1} needs a description`);
    }

    const quantity = Number(item.quantity ?? 1);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw validationError(`Line item ${index + 1} has an invalid quantity`);
    }

    const unitPriceCents = toCents(item.unitPrice ?? item.price ?? 0);
    if (unitPriceCents < 0) {
      throw validationError(`Line item ${index + 1} has a negative price`);
    }

    const lineTotalCents = Math.round(unitPriceCents * quantity);

    return {
      description,
      quantity,
      unitPrice: fromCents(unitPriceCents),
      lineTotal: fromCents(lineTotalCents),
      productId: item.productId || null,
      _cents: { unitPrice: unitPriceCents, lineTotal: lineTotalCents },
    };
  });
}

/**
 * Computes invoice totals.
 *
 * @param {Array} rawItems       line items as sent by the client
 * @param {Object} options       { taxRate (percent), taxEnabled, discountAmount }
 * @returns invoice totals in currency units plus the normalized items
 */
function computeInvoiceTotals(rawItems, options = {}) {
  const items = normalizeItems(rawItems);

  const subtotalCents = items.reduce((sum, item) => sum + item._cents.lineTotal, 0);
  if (subtotalCents > toCents(MAX_MONEY)) {
    throw validationError('Invoice total exceeds the maximum allowed amount');
  }

  const taxRate = Number(options.taxRate ?? 0);
  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
    throw validationError('Tax rate must be between 0 and 100');
  }

  let discountCents = toCents(options.discountAmount ?? 0);
  if (discountCents < 0) {
    throw validationError('Discount cannot be negative');
  }
  if (discountCents > subtotalCents) {
    throw validationError('Discount cannot be greater than the subtotal');
  }

  const taxableCents = subtotalCents - discountCents;
  const taxEnabled = options.taxEnabled !== false;
  const taxCents = taxEnabled ? Math.round((taxableCents * taxRate) / 100) : 0;
  const totalCents = taxableCents + taxCents;

  return {
    items: items.map(({ _cents, ...item }) => item),
    subtotal: fromCents(subtotalCents),
    discountAmount: fromCents(discountCents),
    taxRate,
    taxAmount: fromCents(taxCents),
    totalAmount: fromCents(totalCents),
  };
}

/**
 * Derives the payment status from money actually received.
 * A fully paid invoice can never be reverted to "Unpaid" by a stale client.
 */
function derivePaymentStatus({ totalAmount, amountPaid }) {
  const totalCents = toCents(totalAmount);
  const paidCents = toCents(amountPaid);

  if (paidCents <= 0) return 'unpaid';
  if (paidCents >= totalCents) return 'paid';
  return 'partial';
}

/**
 * Applies a payment to an invoice, guarding against:
 *  - negative or zero payments
 *  - overpayment
 *  - duplicate transaction references
 */
function applyPayment({ totalAmount, amountPaid, amount, reference, existingReferences = [] }) {
  const amountCents = toCents(amount);
  if (!Number.isFinite(Number(amount)) || amountCents <= 0) {
    throw validationError('Payment amount must be greater than zero');
  }
  if (reference && existingReferences.includes(reference)) {
    throw conflictError('A payment with this reference has already been recorded');
  }

  const totalCents = toCents(totalAmount);
  const paidCents = toCents(amountPaid);
  const outstandingCents = Math.max(totalCents - paidCents, 0);

  if (amountCents > outstandingCents) {
    throw validationError(
      `Payment exceeds the outstanding balance of ${fromCents(outstandingCents).toFixed(2)}`
    );
  }

  const newPaidCents = paidCents + amountCents;
  return {
    amountPaid: fromCents(newPaidCents),
    balanceDue: fromCents(Math.max(totalCents - newPaidCents, 0)),
    paymentStatus: derivePaymentStatus({
      totalAmount: fromCents(totalCents),
      amountPaid: fromCents(newPaidCents),
    }),
  };
}

function validationError(message) {
  const error = new Error(message);
  error.name = 'ValidationError';
  error.status = 400;
  return error;
}

function conflictError(message) {
  const error = new Error(message);
  error.name = 'ConflictError';
  error.status = 409;
  return error;
}

module.exports = {
  toCents,
  fromCents,
  roundMoney,
  normalizeItems,
  computeInvoiceTotals,
  derivePaymentStatus,
  applyPayment,
  validationError,
  conflictError,
};
