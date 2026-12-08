const crypto = require('crypto');
const { toCents, fromCents } = require('./invoiceMath');

/**
 * POS money mathematics.
 *
 * All arithmetic happens in integer cents. The server is the only authority
 * on prices, discounts, tax and totals: a client can propose a price override
 * only when it holds that permission, and every total is recomputed here.
 *
 * Tax-inclusive pricing is the Kenyan shelf-price convention: the unit price
 * already contains VAT, so tax is extracted from the line rather than added.
 */

const MAX_ITEMS = 200;
const MAX_QUANTITY = 100000;
const PAYMENT_METHODS = ['cash', 'mpesa', 'card', 'bank', 'other'];
const COMPLETED_METHODS = ['cash', 'card', 'bank', 'other'];

function httpError(message, status = 400, code) {
  const error = new Error(message);
  error.status = status;
  if (code) error.code = code;
  return error;
}

function roundCents(value) {
  return Math.round(Number(value) || 0);
}

function asRate(value) {
  const rate = Number(value);
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
    throw httpError('Tax rate must be between 0 and 100');
  }
  return rate;
}

/**
 * Computes sale totals from already-resolved line items.
 * Each item must carry: unitPrice, quantity, costPrice, taxable, and may
 * carry discountAmount or discountPercent.
 */
function computeSaleTotals({
  items,
  taxRate = 0,
  taxEnabled = true,
  taxInclusive = true,
  cartDiscountAmount = 0,
  cartDiscountPercent = 0,
}) {
  if (!Array.isArray(items) || items.length === 0) {
    throw httpError('A sale needs at least one item');
  }
  if (items.length > MAX_ITEMS) {
    throw httpError(`A sale cannot have more than ${MAX_ITEMS} items`);
  }

  const rate = asRate(taxRate);
  const lines = items.map((item, index) => {
    const quantity = Number(item.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > MAX_QUANTITY) {
      throw httpError(`Item ${index + 1} has an invalid quantity`);
    }

    const unitPriceCents = toCents(item.unitPrice);
    if (unitPriceCents < 0) throw httpError(`Item ${index + 1} has a negative price`);

    const grossBeforeCents = roundCents(unitPriceCents * quantity);

    let discountCents = 0;
    if (item.discountPercent !== undefined && item.discountPercent !== null && item.discountPercent !== '') {
      const percent = Number(item.discountPercent);
      if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
        throw httpError(`Item ${index + 1} has an invalid discount percentage`);
      }
      discountCents = roundCents((grossBeforeCents * percent) / 100);
    } else if (item.discountAmount !== undefined && item.discountAmount !== null && item.discountAmount !== '') {
      discountCents = toCents(item.discountAmount);
      if (discountCents < 0) throw httpError(`Item ${index + 1} has a negative discount`);
    }
    if (discountCents > grossBeforeCents) {
      throw httpError(`Item ${index + 1} discount is larger than its price`);
    }

    return {
      ...item,
      quantity,
      unitPriceCents,
      grossBeforeCents,
      lineDiscountCents: discountCents,
      grossCents: grossBeforeCents - discountCents,
    };
  });

  const grossTotalCents = lines.reduce((sum, line) => sum + line.grossCents, 0);

  let cartDiscountCents = 0;
  if (cartDiscountPercent !== undefined && cartDiscountPercent !== null && cartDiscountPercent !== '') {
    const percent = Number(cartDiscountPercent);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      throw httpError('Discount percentage must be between 0 and 100');
    }
    cartDiscountCents = roundCents((grossTotalCents * percent) / 100);
  } else if (cartDiscountAmount !== undefined && cartDiscountAmount !== null && cartDiscountAmount !== '') {
    cartDiscountCents = toCents(cartDiscountAmount);
    if (cartDiscountCents < 0) throw httpError('Discount cannot be negative');
  }
  if (cartDiscountCents > grossTotalCents) {
    throw httpError('Discount cannot be greater than the subtotal');
  }

  // Allocate the cart discount by line weight so tax is computed on the real
  // net price of each line and the cents add up exactly.
  let allocated = 0;
  const pricedLines = lines.map((line, index) => {
    let cartShare = 0;
    if (cartDiscountCents > 0 && grossTotalCents > 0) {
      cartShare = index === lines.length - 1
        ? cartDiscountCents - allocated
        : roundCents((cartDiscountCents * line.grossCents) / grossTotalCents);
      if (cartShare > line.grossCents) cartShare = line.grossCents;
      allocated += cartShare;
    }

    const netGrossCents = line.grossCents - cartShare;
    const taxable = line.taxable !== false && taxEnabled !== false && rate > 0;

    let lineTaxCents = 0;
    let lineNetCents = netGrossCents;
    if (taxable) {
      if (taxInclusive !== false) {
        lineTaxCents = roundCents((netGrossCents * rate) / (100 + rate));
        lineNetCents = netGrossCents - lineTaxCents;
      } else {
        lineTaxCents = roundCents((netGrossCents * rate) / 100);
        lineNetCents = netGrossCents;
      }
    }

    return {
      ...line,
      taxRate: taxable ? rate : 0,
      taxCents: lineTaxCents,
      netCents: lineNetCents,
      totalCents: lineNetCents + lineTaxCents,
      discountCents: line.lineDiscountCents + cartShare,
    };
  });

  const subtotalCents = pricedLines.reduce((sum, line) => sum + line.netCents, 0);
  const taxCents = pricedLines.reduce((sum, line) => sum + line.taxCents, 0);
  const totalCents = subtotalCents + taxCents;
  const discountCents = pricedLines.reduce((sum, line) => sum + line.discountCents, 0);

  return {
    items: pricedLines.map((line) => ({
      productId: line.productId,
      name: line.name,
      sku: line.sku,
      barcode: line.barcode,
      variationId: line.variationId,
      variationName: line.variationName,
      variationSku: line.variationSku,
      quantity: line.quantity,
      unitPrice: fromCents(line.unitPriceCents),
      costPrice: fromCents(toCents(line.costPrice)),
      discountAmount: fromCents(line.discountCents),
      taxRate: line.taxRate,
      taxAmount: fromCents(line.taxCents),
      lineSubtotal: fromCents(line.netCents),
      lineTotal: fromCents(line.totalCents),
      trackInventory: line.trackInventory !== false,
    })),
    subtotal: fromCents(subtotalCents),
    discountAmount: fromCents(discountCents),
    taxRate: rate,
    taxAmount: fromCents(taxCents),
    totalAmount: fromCents(totalCents),
    _cents: { subtotal: subtotalCents, tax: taxCents, total: totalCents, discount: discountCents },
  };
}

/**
 * Validates the tender and turns it into payment rows.
 * Cash may overpay (change is given); a sale with an M-Pesa payment that is
 * still pending may not overpay, because change cannot be handed over before
 * the money arrives.
 */
function normalizePayments(rawPayments, totalCents) {
  if (!Array.isArray(rawPayments) || rawPayments.length === 0) {
    throw httpError('At least one payment is required');
  }

  let sumCents = 0;
  let pendingCents = 0;
  let cashCents = 0;
  const payments = rawPayments.map((raw, index) => {
    if (!raw || typeof raw !== 'object') throw httpError(`Payment ${index + 1} is invalid`);
    const method = String(raw.method || '').toLowerCase();
    if (!PAYMENT_METHODS.includes(method)) {
      throw httpError(`Payment ${index + 1} has an unsupported method`);
    }
    const amountCents = toCents(raw.amount);
    if (amountCents <= 0) throw httpError(`Payment ${index + 1} must be greater than zero`);

    if (method === 'mpesa') {
      const phone = String(raw.phone || '').replace(/\D/g, '');
      if (phone.length < 9) throw httpError('An M-Pesa phone number is required');
      pendingCents += amountCents;
    } else {
      if (!COMPLETED_METHODS.includes(method)) throw httpError('Unsupported payment method');
    }
    if (method === 'cash') cashCents += amountCents;
    sumCents += amountCents;

    return {
      paymentId: crypto.randomUUID(),
      method,
      amount: fromCents(amountCents),
      status: method === 'mpesa' ? 'pending' : 'completed',
      reference: raw.reference ? String(raw.reference).trim().slice(0, 120) : undefined,
      phone: raw.phone ? String(raw.phone).trim() : undefined,
      provider: raw.provider ? String(raw.provider).trim() : method,
      paidAt: method === 'mpesa' ? undefined : new Date(),
    };
  });

  if (sumCents < totalCents) {
    throw httpError(
      `Payment is short by ${fromCents(totalCents - sumCents).toFixed(2)}. Add another payment method.`,
      400,
      'PAYMENT_SHORT'
    );
  }

  const changeCents = sumCents - totalCents;
  if (changeCents > 0) {
    if (pendingCents > 0) {
      throw httpError('A split payment with pending M-Pesa cannot be overpaid');
    }
    if (cashCents < changeCents) {
      throw httpError('Change can only be given from a cash payment');
    }
  }

  return {
    payments,
    sumCents,
    changeCents,
    pendingCents,
    cashCents,
  };
}

module.exports = {
  MAX_ITEMS,
  PAYMENT_METHODS,
  httpError,
  computeSaleTotals,
  normalizePayments,
};
