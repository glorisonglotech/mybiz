/**
 * POS integration tests against the real Express app and an in-memory MongoDB.
 *
 * Covers the money-critical paths: server-side tax/totals, atomic stock,
 * change handling, idempotent retries, M-Pesa refusal without credentials,
 * refunds, voids, register reconciliation, offline sync, tenant isolation and
 * POS role permissions.
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'pos-integration-test-secret';

// Force the M-Pesa path to be treated as unconfigured for deterministic tests.
delete process.env.MPESA_CONSUMER_KEY;
delete process.env.SAFARICOM_CONSUMER_KEY;
delete process.env.MPESA_CONSUMER_SECRET;
delete process.env.SAFARICOM_CONSUMER_SECRET;
delete process.env.MPESA_SHORTCODE;
delete process.env.BUSINESS_SHORT_CODE;
delete process.env.MPESA_PASSKEY;
delete process.env.SAFARICOM_PASSKEY;

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const request = require('supertest');
const bcrypt = require('bcryptjs');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { createApp } = require('../app');
const Business = require('../models/business');
const User = require('../models/user');
const Product = require('../models/product');
const PosSale = require('../models/posSale');
const PosSession = require('../models/posSession');
const Transaction = require('../models/transaction');
const Order = require('../models/order');
const { setDefaultPermissions } = require('../middlewares/roleMiddleware');

let mongod;
let app;
let owner;
let other;
let product;
let location;
let register;
let session;

const PASSWORD = 'Sup3rSecret!';

async function signupTenant(email, businessName, extra = {}) {
  const res = await request(app)
    .post('/api/auth/register')
    .send({ name: 'POS Owner', email, password: PASSWORD, businessName, ...extra });
  return res;
}

async function tokenFor(email) {
  const res = await request(app).post('/api/auth/login').send({ email, password: PASSWORD });
  return res.body.token;
}

const auth = (token) => ({ Authorization: `Bearer ${token}` });

const salePayload = (overrides = {}) => ({
  items: [{ productId: String(product._id), quantity: 1 }],
  payments: [{ method: 'cash', amount: 1160 }],
  idempotencyKey: `test-${Math.random().toString(36).slice(2)}`,
  ...overrides,
});

const EXTERNAL_MONGO = process.env.MONGO_TEST_URI;

test.before(async () => {
  if (EXTERNAL_MONGO) {
    await mongoose.connect(EXTERNAL_MONGO);
    await mongoose.connection.dropDatabase();
    await mongoose.connection.syncIndexes();
  } else {
    // This machine can take well over the 10 s default to start mongod.
    mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 120000 } });
    await mongoose.connect(mongod.getUri('mybiz_pos_test'));
  }
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  app = createApp();

  const first = await signupTenant('owner@pos.test', 'Test Biz');
  assert.equal(first.status, 201, JSON.stringify(first.body));
  owner = {
    token: first.body.token,
    businessId: first.body.business.id,
    subdomain: first.body.business.subdomain,
    email: 'owner@pos.test',
  };

  const second = await signupTenant('other@pos.test', 'Other Biz');
  assert.equal(second.status, 201, JSON.stringify(second.body));
  other = {
    token: second.body.token,
    businessId: second.body.business.id,
    subdomain: second.body.business.subdomain,
    email: 'other@pos.test',
  };

  const created = await request(app)
    .post('/api/products')
    .set(auth(owner.token))
    .send({
      name: 'Cement 50kg',
      sku: 'CEM-POS',
      category: 'Building',
      supplierName: 'Bamburi',
      price: 1160,
      stockQuantity: 10,
      reorderLevel: 3,
    });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  product = created.body;

  // A staff account in the same business, for RBAC checks.
  const staff = await User.create({
    name: 'Till Staff',
    email: 'staff@pos.test',
    password: await bcrypt.hash(PASSWORD, 12),
    role: 'staff',
    businessId: owner.businessId,
    permissions: setDefaultPermissions('staff'),
    accountStatus: 'active',
  });
  assert.ok(staff._id);
});

test.after(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
  setTimeout(() => process.exit(process.exitCode || 0), 300).unref();
});

test('POS bootstrap exposes the catalog, tax settings and permissions', async () => {
  const res = await request(app).get('/api/pos/bootstrap').set(auth(owner.token));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.products.length, 1);
  assert.equal(res.body.products[0].barcode, undefined);
  assert.equal(res.body.business.taxRate, 16);
  assert.equal(res.body.permissions.canUsePOS, true);
  assert.equal(res.body.mpesaConfigured, false);
  assert.ok(res.body.settings);
});

test('a cash sale computes tax inclusively, gives change and updates every integration', async () => {
  const before = Number((await Product.findById(product._id)).stockQuantity);

  const res = await request(app)
    .post('/api/pos/sales')
    .set(auth(owner.token))
    .set('Idempotency-Key', 'sale-cash-1')
    .send({
      items: [{ productId: String(product._id), quantity: 2 }],
      payments: [{ method: 'cash', amount: 2500 }],
      idempotencyKey: 'sale-cash-1',
    });

  assert.equal(res.status, 201, JSON.stringify(res.body));
  const sale = res.body.sale;
  assert.equal(sale.status, 'completed');
  assert.equal(sale.subtotal, 2000);
  assert.equal(sale.taxAmount, 320);
  assert.equal(sale.totalAmount, 2320);
  assert.equal(sale.paidAmount, 2320);
  assert.equal(sale.changeAmount, 180);
  assert.equal(sale.payments[0].amount, 2500);
  assert.equal(sale.payments[0].appliedAmount, 2320);
  assert.match(sale.saleNumber, /^POS-\d{4}-00001$/);
  assert.match(sale.receiptNumber, /^RCPT-\d{4}-00001$/);

  const after = Number((await Product.findById(product._id)).stockQuantity);
  assert.equal(after, before - 2, 'stock must be deducted once');

  const ledger = await Transaction.find({
    businessId: owner.businessId,
    category: 'pos_sale',
  });
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].amount, 2320, 'revenue is the sale total, not the cash tendered');

  const order = await Order.findOne({ businessId: owner.businessId, orderId: /POS-/ });
  assert.ok(order, 'a POS sale must produce an order record');
  assert.equal(order.total, 2320);
  assert.equal(order.paymentStatus, 'Paid');

  // Receipt JSON and a real PDF
  const receipt = await request(app)
    .get(`/api/pos/sales/${sale._id}/receipt`)
    .set(auth(owner.token));
  assert.equal(receipt.status, 200);
  assert.equal(receipt.body.receipt.totals.totalAmount, 2320);
  assert.equal(receipt.body.receipt.items[0].quantity, 2);

  const pdf = await request(app)
    .get(`/api/pos/sales/${sale._id}/receipt.pdf`)
    .set(auth(owner.token))
    .buffer(true)
    .parse((response, callback) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => callback(null, Buffer.concat(chunks)));
    });
  assert.equal(pdf.status, 200);
  assert.match(pdf.headers['content-type'], /application\/pdf/);
  assert.equal(pdf.body.slice(0, 5).toString(), '%PDF-');
});

test('replaying the same idempotency key never charges or deducts twice', async () => {
  const stockBefore = Number((await Product.findById(product._id)).stockQuantity);
  const ledgerBefore = await Transaction.countDocuments({
    businessId: owner.businessId,
    category: 'pos_sale',
  });

  const res = await request(app)
    .post('/api/pos/sales')
    .set(auth(owner.token))
    .send({
      items: [{ productId: String(product._id), quantity: 2 }],
      payments: [{ method: 'cash', amount: 2500 }],
      idempotencyKey: 'sale-cash-1',
    });

  assert.equal(res.status, 200);
  assert.equal(res.body.duplicate, true);
  assert.equal(Number((await Product.findById(product._id)).stockQuantity), stockBefore);

  const ledgerAfter = await Transaction.countDocuments({
    businessId: owner.businessId,
    category: 'pos_sale',
  });
  assert.equal(ledgerAfter, ledgerBefore);
});

test('barcodes can be assigned and resolved to the exact product', async () => {
  const assigned = await request(app)
    .post('/api/pos/products/barcode')
    .set(auth(owner.token))
    .send({ productId: String(product._id), barcode: '6161100998877' });
  assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
  assert.equal(assigned.body.product.barcode, '6161100998877');

  const lookup = await request(app)
    .get('/api/pos/products/barcode/6161100998877')
    .set(auth(owner.token));
  assert.equal(lookup.status, 200);
  assert.equal(lookup.body.product.sku, 'CEM-POS');
  assert.equal(lookup.body.matchedVariation, null);

  const missing = await request(app)
    .get('/api/pos/products/barcode/0000000000000')
    .set(auth(owner.token));
  assert.equal(missing.status, 404);
});

test('a price override needs both the setting and the permission', async () => {
  const blocked = await request(app)
    .post('/api/pos/sales')
    .set(auth(owner.token))
    .send({
      items: [{ productId: String(product._id), quantity: 1, unitPrice: 1000 }],
      payments: [{ method: 'cash', amount: 1000 }],
      idempotencyKey: 'override-blocked',
    });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.code, 'PRICE_OVERRIDE_FORBIDDEN');

  const enabled = await request(app)
    .put('/api/pos/settings')
    .set(auth(owner.token))
    .send({ allowPriceOverride: true });
  assert.equal(enabled.status, 200, JSON.stringify(enabled.body));

  const allowed = await request(app)
    .post('/api/pos/sales')
    .set(auth(owner.token))
    .send({
      items: [{ productId: String(product._id), quantity: 1, unitPrice: 1000 }],
      payments: [{ method: 'cash', amount: 1000 }],
      idempotencyKey: 'override-allowed',
    });
  assert.equal(allowed.status, 201, JSON.stringify(allowed.body));
  assert.equal(allowed.body.sale.items[0].unitPrice, 1000);
  assert.equal(allowed.body.sale.totalAmount, 1000);

  // Staff may use the till but never override a price, even with the setting on.
  const staffToken = await tokenFor('staff@pos.test');
  const staff = await request(app)
    .post('/api/pos/sales')
    .set(auth(staffToken))
    .send({
      items: [{ productId: String(product._id), quantity: 1, unitPrice: 1000 }],
      payments: [{ method: 'cash', amount: 1000 }],
      idempotencyKey: 'override-staff',
    });
  assert.equal(staff.status, 403);
  assert.equal(staff.body.code, 'PRICE_OVERRIDE_FORBIDDEN');
});

test('M-Pesa is refused before stock moves when Daraja is not configured', async () => {
  const stockBefore = Number((await Product.findById(product._id)).stockQuantity);
  const res = await request(app)
    .post('/api/pos/sales')
    .set(auth(owner.token))
    .send({
      items: [{ productId: String(product._id), quantity: 1 }],
      payments: [{ method: 'mpesa', amount: 1160, phone: '0712345678' }],
      idempotencyKey: 'sale-mpesa-unconfigured',
    });

  assert.equal(res.status, 503);
  assert.equal(res.body.code, 'MPESA_NOT_CONFIGURED');
  assert.equal(Number((await Product.findById(product._id)).stockQuantity), stockBefore);
});

test('stock validation refuses a sale larger than available stock', async () => {
  const res = await request(app)
    .post('/api/pos/sales')
    .set(auth(owner.token))
    .send({
      items: [{ productId: String(product._id), quantity: 999 }],
      payments: [{ method: 'cash', amount: 1200000 }],
      idempotencyKey: 'sale-oversold',
    });
  assert.equal(res.status, 409);
  assert.equal(res.body.code, 'INSUFFICIENT_STOCK');
  assert.ok(Array.isArray(res.body.conflicts));
});

test('a partial refund restocks only returned units and writes one offsetting entry', async () => {
  const sale = await PosSale.findOne({ businessId: owner.businessId, idempotencyKey: 'sale-cash-1' });
  const stockBefore = Number((await Product.findById(product._id)).stockQuantity);

  const refund = await request(app)
    .post(`/api/pos/sales/${sale._id}/refund`)
    .set(auth(owner.token))
    .send({
      items: [{ productId: String(product._id), quantity: 1 }],
      reason: 'Damaged bag',
      method: 'cash',
    });

  assert.equal(refund.status, 200, JSON.stringify(refund.body));
  assert.equal(refund.body.sale.status, 'partially_refunded');
  assert.equal(refund.body.sale.refundedAmount, 1160);
  assert.equal(Number((await Product.findById(product._id)).stockQuantity), stockBefore + 1);

  const expense = await Transaction.findOne({
    businessId: owner.businessId,
    category: 'pos_refund',
  });
  assert.equal(expense.amount, 1160);

  const overRefund = await request(app)
    .post(`/api/pos/sales/${sale._id}/refund`)
    .set(auth(owner.token))
    .send({ amount: 5000, reason: 'Too much' });
  assert.equal(overRefund.status, 400);
});

test('voiding a sale restores stock and reverses revenue', async () => {
  const stockBefore = Number((await Product.findById(product._id)).stockQuantity);
  const created = await request(app)
    .post('/api/pos/sales')
    .set(auth(owner.token))
    .send(salePayload({ idempotencyKey: 'sale-to-void' }));
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(Number((await Product.findById(product._id)).stockQuantity), stockBefore - 1);

  const voided = await request(app)
    .post(`/api/pos/sales/${created.body.sale._id}/void`)
    .set(auth(owner.token))
    .send({ reason: 'Customer changed their mind' });
  assert.equal(voided.status, 200, JSON.stringify(voided.body));
  assert.equal(voided.body.sale.status, 'voided');
  assert.equal(Number((await Product.findById(product._id)).stockQuantity), stockBefore);

  const voidEntry = await Transaction.findOne({
    businessId: owner.businessId,
    category: 'pos_void',
  });
  assert.equal(voidEntry.amount, 1160);
});

test('registers open, reconcile cash exactly and close with the discrepancy recorded', async () => {
  const locRes = await request(app)
    .post('/api/locations')
    .set(auth(owner.token))
    .send({
      name: 'CBD Branch',
      address: '1 Kenyatta Ave',
      city: 'Nairobi',
      phone: '+254700000010',
      manager: 'POS Owner',
    });
  assert.equal(locRes.status, 201, JSON.stringify(locRes.body));
  location = locRes.body.location;

  const regRes = await request(app)
    .post('/api/pos/registers')
    .set(auth(owner.token))
    .send({ name: 'Main Till', locationId: String(location._id), defaultFloat: 1000 });
  assert.equal(regRes.status, 201, JSON.stringify(regRes.body));
  register = regRes.body.register;

  const open = await request(app)
    .post('/api/pos/sessions/open')
    .set(auth(owner.token))
    .send({ registerId: String(register._id), openingFloat: 1000 });
  assert.equal(open.status, 201, JSON.stringify(open.body));
  session = open.body.session;

  const sale = await request(app)
    .post('/api/pos/sales')
    .set(auth(owner.token))
    .send(
      salePayload({
        idempotencyKey: 'sale-in-session',
        registerId: String(register._id),
        locationId: String(location._id),
        payments: [{ method: 'cash', amount: 1160 }],
      })
    );
  assert.equal(sale.status, 201, JSON.stringify(sale.body));
  assert.equal(String(sale.body.sale.sessionId), String(session._id));

  const current = await request(app)
    .get('/api/pos/sessions/current')
    .set(auth(owner.token));
  assert.equal(current.status, 200);
  const openSession = current.body.sessions.find((row) => String(row._id) === String(session._id));
  assert.ok(openSession);
  assert.equal(openSession.summary.expectedCash, 2160);

  const close = await request(app)
    .post(`/api/pos/sessions/${session._id}/close`)
    .set(auth(owner.token))
    .send({ countedCash: 2100, notes: 'Short by 60' });
  assert.equal(close.status, 200, JSON.stringify(close.body));
  assert.equal(close.body.session.expectedCash, 2160);
  assert.equal(close.body.session.discrepancy, -60);
  assert.equal(close.body.session.status, 'closed');
});

test('branch stock is enforced per location and a failed sale rolls back cleanly', async () => {
  const created = await request(app)
    .post('/api/products')
    .set(auth(owner.token))
    .send({
      name: 'Branch Cement',
      sku: 'CEM-BRANCH',
      category: 'Building',
      supplierName: 'Bamburi',
      price: 1160,
      stockQuantity: 10,
    });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const branchProduct = created.body;

  const set = await request(app)
    .put('/api/pos/inventory/levels')
    .set(auth(owner.token))
    .send({
      locationId: String(location._id),
      productId: String(branchProduct._id),
      quantity: 5,
      note: 'Opening allocation',
    });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal(Number(set.body.level.quantity), 5);

  const afterAllocation = Number((await Product.findById(branchProduct._id)).stockQuantity);
  const blocked = await request(app)
    .post('/api/pos/sales')
    .set(auth(owner.token))
    .send({
      items: [{ productId: String(branchProduct._id), quantity: 6 }],
      payments: [{ method: 'cash', amount: 6960 }],
      locationId: String(location._id),
      idempotencyKey: 'branch-oversell',
    });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.code, 'INSUFFICIENT_BRANCH_STOCK');
  assert.equal(
    Number((await Product.findById(branchProduct._id)).stockQuantity),
    afterAllocation,
    'the product stock deducted before the branch check must be rolled back'
  );

  const ok = await request(app)
    .post('/api/pos/sales')
    .set(auth(owner.token))
    .send({
      items: [{ productId: String(branchProduct._id), quantity: 2 }],
      payments: [{ method: 'cash', amount: 2320 }],
      locationId: String(location._id),
      idempotencyKey: 'branch-sale',
    });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));

  const levels = await request(app)
    .get('/api/pos/inventory/levels')
    .query({ locationId: String(location._id) })
    .set(auth(owner.token));
  assert.equal(levels.status, 200, JSON.stringify(levels.body));
  const row = levels.body.levels.find(
    (level) => String(level.productId) === String(branchProduct._id)
  );
  assert.equal(Number(row.quantity), 3);
});

test('offline sync replays once, reports duplicates and never double-sells', async () => {
  const stockBefore = Number((await Product.findById(product._id)).stockQuantity);
  const payload = salePayload({
    idempotencyKey: 'offline-sale-1',
    offlineId: 'offline-sale-1',
    clientCreatedAt: new Date().toISOString(),
  });

  const first = await request(app)
    .post('/api/pos/sales/sync')
    .set(auth(owner.token))
    .send({ sales: [payload] });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.synced, 1);
  assert.equal(Number((await Product.findById(product._id)).stockQuantity), stockBefore - 1);

  const second = await request(app)
    .post('/api/pos/sales/sync')
    .set(auth(owner.token))
    .send({ sales: [payload] });
  assert.equal(second.status, 200);
  assert.equal(second.body.duplicates, 1);
  assert.equal(Number((await Product.findById(product._id)).stockQuantity), stockBefore - 1);
});

test('POS reports and audit are tenant scoped and populated', async () => {
  const report = await request(app)
    .get('/api/pos/reports/summary')
    .set(auth(owner.token));
  assert.equal(report.status, 200, JSON.stringify(report.body));
  assert.ok(report.body.totals.grossSales > 0);
  assert.ok(report.body.methods.some((row) => row.method === 'cash'));
  assert.ok(report.body.topProducts.length >= 1);

  const audit = await request(app)
    .get('/api/pos/audit')
    .set(auth(owner.token));
  assert.equal(audit.status, 200);
  assert.ok(audit.body.logs.length > 0);
  assert.ok(audit.body.logs.every((log) => String(log.businessId) === String(owner.businessId)));

  // The other business is its own tenant: it may read its own (empty) report,
  // but must never see the first business's numbers.
  const otherReport = await request(app)
    .get('/api/pos/reports/summary')
    .set(auth(other.token));
  assert.equal(otherReport.status, 200);
  assert.equal(otherReport.body.totals.grossSales, 0);

  // Staff may sell, but POS reports and audit require canViewPOSReports.
  const staffToken = await tokenFor('staff@pos.test');
  const staffAudit = await request(app)
    .get('/api/pos/audit')
    .set(auth(staffToken));
  assert.equal(staffAudit.status, 403, 'reports need canViewPOSReports');

  const staffReport = await request(app)
    .get('/api/pos/reports/summary')
    .set(auth(staffToken));
  assert.equal(staffReport.status, 403);
});

test('a second business cannot sell the first business product', async () => {
  const stockBefore = Number((await Product.findById(product._id)).stockQuantity);
  const res = await request(app)
    .post('/api/pos/sales')
    .set(auth(other.token))
    .send({
      items: [{ productId: String(product._id), quantity: 1 }],
      payments: [{ method: 'cash', amount: 1160 }],
      idempotencyKey: 'cross-tenant-sale',
    });

  assert.equal(res.status, 404);
  assert.equal(Number((await Product.findById(product._id)).stockQuantity), stockBefore);

  const sale = await PosSale.findOne({ businessId: owner.businessId });
  const read = await request(app)
    .get(`/api/pos/sales/${sale._id}`)
    .set(auth(other.token));
  assert.equal(read.status, 404);
});

test('staff can sell but cannot refund or open registers', async () => {
  const staffToken = await tokenFor('staff@pos.test');

  const sale = await request(app)
    .post('/api/pos/sales')
    .set(auth(staffToken))
    .send(salePayload({ idempotencyKey: 'staff-sale' }));
  assert.equal(sale.status, 201, JSON.stringify(sale.body));

  const refund = await request(app)
    .post(`/api/pos/sales/${sale.body.sale._id}/refund`)
    .set(auth(staffToken))
    .send({ amount: 100, reason: 'Test' });
  assert.equal(refund.status, 403);

  const registerAttempt = await request(app)
    .post('/api/pos/registers')
    .set(auth(staffToken))
    .send({ name: 'Unauthorised Till', locationId: String(location._id) });
  assert.equal(registerAttempt.status, 403);
});

test('registration generates a unique subdomain and blocks reserved names', async () => {
  assert.ok(owner.subdomain);
  assert.notEqual(owner.subdomain, other.subdomain);

  const reserved = await signupTenant('reserved@pos.test', 'Admin', { subdomain: 'admin' });
  assert.equal(reserved.status, 400);

  const checkReserved = await request(app).get('/api/tenant/check-subdomain?value=api');
  assert.equal(checkReserved.status, 400);
  assert.equal(checkReserved.body.available, false);

  const checkTaken = await request(app)
    .get(`/api/tenant/check-subdomain?value=${owner.subdomain}`);
  assert.equal(checkTaken.status, 200);
  assert.equal(checkTaken.body.available, false);
  assert.ok(Array.isArray(checkTaken.body.suggestions));

  const business = await Business.findById(owner.businessId);
  assert.equal(business.subdomain, owner.subdomain);
});

test('a request addressed to another tenant subdomain is refused', async () => {
  const own = await request(app)
    .get('/api/pos/bootstrap')
    .set(auth(owner.token))
    .set('Host', `${owner.subdomain}.mybiz.com`);
  assert.equal(own.status, 200, JSON.stringify(own.body));

  const foreign = await request(app)
    .get('/api/pos/bootstrap')
    .set(auth(owner.token))
    .set('Host', `${other.subdomain}.mybiz.com`);
  assert.equal(foreign.status, 403);
  assert.equal(foreign.body.code, 'TENANT_MISMATCH');
});

test('unauthenticated POS access is rejected', async () => {
  for (const path of ['/api/pos/bootstrap', '/api/pos/sales', '/api/pos/registers']) {
    const res = await request(app).get(path);
    assert.equal(res.status, 401, `${path} should require authentication`);
  }
});
