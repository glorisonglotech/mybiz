const test = require('node:test');
const assert = require('node:assert/strict');

const {
  toCents,
  roundMoney,
  computeInvoiceTotals,
  derivePaymentStatus,
  applyPayment,
  normalizeItems,
} = require('../services/invoiceMath');

test('toCents converts currency to integer cents without float drift', () => {
  assert.equal(toCents(0.1 + 0.2), 30);
  assert.equal(toCents('19.99'), 1999);
  assert.equal(toCents(undefined), 0);
  assert.equal(toCents('not-a-number'), 0);
});

test('roundMoney rounds half up to two decimals', () => {
  assert.equal(roundMoney(10.005), 10.01);
  assert.equal(roundMoney(10.004), 10);
  assert.equal(roundMoney(1234.5678), 1234.57);
});

test('computeInvoiceTotals sums line items and applies 16% VAT', () => {
  const totals = computeInvoiceTotals(
    [
      { description: 'Rice 5kg', quantity: 2, unitPrice: 650 },
      { description: 'Cooking oil 1L', quantity: 3, unitPrice: 320.5 },
    ],
    { taxRate: 16, taxEnabled: true, discountAmount: 100 }
  );

  assert.equal(totals.subtotal, 2261.5);
  assert.equal(totals.discountAmount, 100);
  assert.equal(totals.taxAmount, 345.84); // 2161.5 * 0.16 = 345.84
  assert.equal(totals.totalAmount, 2507.34);
  assert.equal(totals.items.length, 2);
  assert.equal(totals.items[0].lineTotal, 1300);
});

test('computeInvoiceTotals can disable tax and defaults to zero tax', () => {
  const totals = computeInvoiceTotals([{ description: 'Service fee', quantity: 1, unitPrice: 5000 }], {
    taxEnabled: false,
  });
  assert.equal(totals.taxRate, 0);
  assert.equal(totals.taxAmount, 0);
  assert.equal(totals.totalAmount, 5000);
});

test('computeInvoiceTotals rejects an empty invoice', () => {
  assert.throws(() => computeInvoiceTotals([], {}), /at least one line item/);
  assert.throws(() => computeInvoiceTotals(undefined, {}), /at least one line item/);
});

test('normalizeItems rejects invalid quantities and negative prices', () => {
  assert.throws(() => normalizeItems([{ description: 'x', quantity: 0, unitPrice: 10 }]), /invalid quantity/);
  assert.throws(() => normalizeItems([{ description: 'x', quantity: 1, unitPrice: -5 }]), /negative price/);
  assert.throws(() => normalizeItems([{ quantity: 1, unitPrice: 10 }]), /needs a description/);
});

test('computeInvoiceTotals rejects a discount larger than the subtotal', () => {
  assert.throws(
    () => computeInvoiceTotals([{ description: 'Item', quantity: 1, unitPrice: 100 }], { discountAmount: 500 }),
    /Discount cannot be greater than the subtotal/
  );
});

test('derivePaymentStatus reflects money actually received', () => {
  assert.equal(derivePaymentStatus({ totalAmount: 1000, amountPaid: 0 }), 'unpaid');
  assert.equal(derivePaymentStatus({ totalAmount: 1000, amountPaid: 400 }), 'partial');
  assert.equal(derivePaymentStatus({ totalAmount: 1000, amountPaid: 1000 }), 'paid');
  assert.equal(derivePaymentStatus({ totalAmount: 1000, amountPaid: 1200 }), 'paid');
});

test('applyPayment records a partial payment and the remaining balance', () => {
  const result = applyPayment({ totalAmount: 2507.34, amountPaid: 0, amount: 500 });
  assert.equal(result.amountPaid, 500);
  assert.equal(result.balanceDue, 2007.34);
  assert.equal(result.paymentStatus, 'partial');
});

test('applyPayment settles the invoice exactly', () => {
  const result = applyPayment({ totalAmount: 1000, amountPaid: 400, amount: 600 });
  assert.equal(result.amountPaid, 1000);
  assert.equal(result.balanceDue, 0);
  assert.equal(result.paymentStatus, 'paid');
});

test('applyPayment refuses overpayment', () => {
  assert.throws(
    () => applyPayment({ totalAmount: 1000, amountPaid: 900, amount: 200 }),
    /exceeds the outstanding balance/
  );
});

test('applyPayment refuses zero or negative amounts', () => {
  assert.throws(() => applyPayment({ totalAmount: 1000, amountPaid: 0, amount: 0 }), /greater than zero/);
  assert.throws(() => applyPayment({ totalAmount: 1000, amountPaid: 0, amount: -50 }), /greater than zero/);
});

test('applyPayment refuses a replayed M-Pesa reference', () => {
  assert.throws(
    () =>
      applyPayment({
        totalAmount: 1000,
        amountPaid: 0,
        amount: 500,
        reference: 'QKJ3XYZ123',
        existingReferences: ['QKJ3XYZ123'],
      }),
    /already been recorded/
  );
});
