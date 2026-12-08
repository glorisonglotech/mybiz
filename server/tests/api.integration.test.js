/**
 * Integration tests against a real MongoDB instance (in-memory binary).
 *
 * Covers the journey that matters commercially:
 *   register → tenant provisioned → invoice → payment → ledger → summary
 * plus the two things that must never regress:
 *   privilege escalation at signup, and cross-tenant access.
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'integration-test-secret';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { createApp } = require('../app');
const Transaction = require('../models/transaction');
const Invoice = require('../models/invoice');

let mongod;
let app;

const register = async (email, extra = {}) => {
  const res = await request(app)
    .post('/api/auth/register')
    .send({ name: 'Test Owner', email, password: 'Sup3rSecret!', businessName: 'Test Biz', ...extra });
  return res;
};

const EXTERNAL_MONGO = process.env.MONGO_TEST_URI;

test.before(async () => {
  if (EXTERNAL_MONGO) {
    await mongoose.connect(EXTERNAL_MONGO);
    await mongoose.connection.dropDatabase();
    await mongoose.connection.syncIndexes();
  } else {
    // This machine can take well over the 10 s default to start mongod.
    mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 120000 } });
    await mongoose.connect(mongod.getUri('mybiz_test'));
  }
  // Ensure unique/compound indexes exist before the tests rely on them.
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  app = createApp();
});

test.after(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
  // Background services (activity logger, storefront sync) keep timers alive.
  setTimeout(() => process.exit(process.exitCode || 0), 300).unref();
});

test('signup cannot self-assign a privileged role and provisions a tenant', async () => {
  const res = await register('owner@example.com', { role: 'super_admin' });

  assert.equal(res.status, 201);
  assert.equal(res.body.user.role, 'admin');
  assert.ok(res.body.token);
  assert.ok(res.body.business.id, 'a business must be provisioned');
  assert.equal(res.body.user.businessId, res.body.business.id);
});

test('duplicate email is rejected with 409', async () => {
  const res = await register('owner@example.com');
  assert.equal(res.status, 409);
});

test('short passwords are rejected', async () => {
  const res = await request(app)
    .post('/api/auth/register')
    .send({ name: 'A', email: 'short@example.com', password: '123' });
  assert.equal(res.status, 400);
});

test('login returns a token and never reveals whether an email exists', async () => {
  const ok = await request(app)
    .post('/api/auth/login')
    .send({ email: 'owner@example.com', password: 'Sup3rSecret!' });
  assert.equal(ok.status, 200);

  const unknown = await request(app)
    .post('/api/auth/login')
    .send({ email: 'nobody@example.com', password: 'Sup3rSecret!' });
  const wrong = await request(app)
    .post('/api/auth/login')
    .send({ email: 'owner@example.com', password: 'wrong-password' });
  assert.equal(unknown.status, 401);
  assert.equal(wrong.status, 401);
  assert.equal(unknown.body.message, wrong.body.message);
});

test('full invoice journey computes totals, records payments once and reaches the ledger', async () => {
  const auth = (await request(app)
    .post('/api/auth/login')
    .send({ email: 'owner@example.com', password: 'Sup3rSecret!' })).body.token;

  const created = await request(app)
    .post('/api/invoices')
    .set('Authorization', `Bearer ${auth}`)
    .send({
      customerName: 'Wanjiku Hardware',
      clientEmail: 'wanjiku@example.com',
      items: [
        { description: 'Cement 50kg', quantity: 2, unitPrice: 650 },
        { description: 'Binding wire', quantity: 3, unitPrice: 320.5 },
      ],
      discountAmount: 100,
      taxRate: 16,
    });

  assert.equal(created.status, 201, JSON.stringify(created.body));
  const invoice = created.body.invoice;
  assert.equal(invoice.subtotal, 2261.5);
  assert.equal(invoice.taxAmount, 345.84);
  assert.equal(invoice.totalAmount, 2507.34);
  assert.equal(invoice.balanceDue, 2507.34);
  assert.equal(invoice.paymentStatus, 'unpaid');
  assert.match(invoice.invoiceNumber, /^INV-\d{4}-00001$/);

  // Partial payment
  const partial = await request(app)
    .put(`/api/invoices/${invoice._id}/payments`)
    .set('Authorization', `Bearer ${auth}`)
    .send({ amount: 500, method: 'mpesa', reference: 'QKJ123ABC' });
  assert.equal(partial.status, 200, JSON.stringify(partial.body));
  assert.equal(partial.body.invoice.amountPaid, 500);
  assert.equal(partial.body.invoice.balanceDue, 2007.34);
  assert.equal(partial.body.invoice.paymentStatus, 'partial');

  // Replaying the same M-Pesa receipt must not double count
  const replay = await request(app)
    .put(`/api/invoices/${invoice._id}/payments`)
    .set('Authorization', `Bearer ${auth}`)
    .send({ amount: 500, method: 'mpesa', reference: 'QKJ123ABC' });
  assert.equal(replay.status, 409);

  // Overpayment is refused
  const over = await request(app)
    .put(`/api/invoices/${invoice._id}/payments`)
    .set('Authorization', `Bearer ${auth}`)
    .send({ amount: 99999 });
  assert.equal(over.status, 400);

  // Settle via the convenience endpoint
  const settled = await request(app)
    .put(`/api/invoices/${invoice._id}/mark-paid`)
    .set('Authorization', `Bearer ${auth}`)
    .send({});
  assert.equal(settled.status, 200);
  assert.equal(settled.body.invoice.paymentStatus, 'paid');
  assert.equal(settled.body.invoice.balanceDue, 0);

  // A paid invoice is financially immutable
  const edit = await request(app)
    .put(`/api/invoices/${invoice._id}`)
    .set('Authorization', `Bearer ${auth}`)
    .send({ items: [{ description: 'Cheaper thing', quantity: 1, unitPrice: 10 }] });
  assert.equal(edit.status, 409);

  // History protection
  const del = await request(app)
    .delete(`/api/invoices/${invoice._id}`)
    .set('Authorization', `Bearer ${auth}`);
  assert.equal(del.status, 409);

  // Revenue appears exactly once in the ledger
  const ledger = await Transaction.find({ type: 'income' });
  const ledgerTotal = ledger.reduce((sum, row) => sum + row.amount, 0);
  assert.equal(Math.round(ledgerTotal * 100) / 100, 2507.34);

  const summary = await request(app)
    .get('/api/financial-summary')
    .set('Authorization', `Bearer ${auth}`);
  assert.equal(summary.status, 200);
  assert.equal(summary.body.totals.revenue, 2507.34);
  assert.equal(summary.body.totals.profit, 2507.34);
});

test('an invoice cannot be created without line items and a customer', async () => {
  const auth = (await request(app)
    .post('/api/auth/login')
    .send({ email: 'owner@example.com', password: 'Sup3rSecret!' })).body.token;

  const noItems = await request(app)
    .post('/api/invoices')
    .set('Authorization', `Bearer ${auth}`)
    .send({ customerName: 'No Items Ltd' });
  assert.equal(noItems.status, 400);

  const noName = await request(app)
    .post('/api/invoices')
    .set('Authorization', `Bearer ${auth}`)
    .send({ items: [{ description: 'Thing', quantity: 1, unitPrice: 100 }] });
  assert.equal(noName.status, 400);
});

test('expenses are tenant scoped and mirrored into the ledger', async () => {
  const auth = (await request(app)
    .post('/api/auth/login')
    .send({ email: 'owner@example.com', password: 'Sup3rSecret!' })).body.token;

  const created = await request(app)
    .post('/api/expenses')
    .set('Authorization', `Bearer ${auth}`)
    .send({ title: 'Rent', amount: 1500, category: 'rent' });
  assert.equal(created.status, 201);

  const summary = await request(app)
    .get('/api/financial-summary')
    .set('Authorization', `Bearer ${auth}`);
  assert.equal(summary.body.totals.expenses, 1500);
  assert.equal(summary.body.totals.profit, 1007.34);

  const removed = await request(app)
    .delete(`/api/expenses/${created.body.expense._id}`)
    .set('Authorization', `Bearer ${auth}`);
  assert.equal(removed.status, 200);

  const after = await request(app)
    .get('/api/financial-summary')
    .set('Authorization', `Bearer ${auth}`);
  assert.equal(after.body.totals.expenses, 0);
});

test('a second business cannot read, pay or delete the first business records', async () => {
  const second = await register('intruder@example.com');
  assert.equal(second.status, 201);
  const intruderToken = second.body.token;
  assert.notEqual(second.body.business.id, undefined);

  const victimInvoice = await Invoice.findOne({});
  assert.ok(victimInvoice, 'expected an invoice from the earlier journey');

  // Read
  const read = await request(app)
    .get(`/api/invoices/${victimInvoice._id}`)
    .set('Authorization', `Bearer ${intruderToken}`);
  assert.equal(read.status, 404);

  // List is empty, not leaked
  const list = await request(app)
    .get('/api/invoices')
    .set('Authorization', `Bearer ${intruderToken}`);
  assert.equal(list.status, 200);
  assert.deepEqual(list.body, []);

  // Mutate
  const pay = await request(app)
    .put(`/api/invoices/${victimInvoice._id}/payments`)
    .set('Authorization', `Bearer ${intruderToken}`)
    .send({ amount: 10 });
  assert.equal(pay.status, 404);

  const del = await request(app)
    .delete(`/api/invoices/${victimInvoice._id}`)
    .set('Authorization', `Bearer ${intruderToken}`);
  assert.equal(del.status, 404);

  // Financial summary of the intruder sees nothing of the victim
  const summary = await request(app)
    .get('/api/financial-summary')
    .set('Authorization', `Bearer ${intruderToken}`);
  assert.equal(summary.body.totals.revenue, 0);
});

test('SKUs are unique per business, not globally', async () => {
  const first = (await request(app)
    .post('/api/auth/login')
    .send({ email: 'owner@example.com', password: 'Sup3rSecret!' })).body.token;
  const second = (await request(app)
    .post('/api/auth/login')
    .send({ email: 'intruder@example.com', password: 'Sup3rSecret!' })).body.token;

  const payload = { name: 'Cement', sku: 'CEM-50', category: 'Building', supplierName: 'Bamburi', price: 650 };

  const a = await request(app).post('/api/products').set('Authorization', `Bearer ${first}`).send(payload);
  const b = await request(app).post('/api/products').set('Authorization', `Bearer ${second}`).send(payload);
  assert.equal(a.status, 201, JSON.stringify(a.body));
  assert.equal(b.status, 201, JSON.stringify(b.body));

  // Same tenant, same SKU → conflict
  const duplicate = await request(app).post('/api/products').set('Authorization', `Bearer ${first}`).send(payload);
  assert.equal(duplicate.status, 409);

  // Products are not visible across tenants
  const listed = await request(app).get('/api/products').set('Authorization', `Bearer ${second}`);
  assert.equal(listed.body.length, 1);
  assert.equal(listed.body[0].sku, 'CEM-50');
});

const tokenFor = async (email) =>
  (await request(app).post('/api/auth/login').send({ email, password: 'Sup3rSecret!' })).body.token;

test('team members, locations and services are isolated per business', async () => {
  const auth = await tokenFor('owner@example.com');
  const other = await tokenFor('intruder@example.com');

  const member = await request(app)
    .post('/api/team')
    .set('Authorization', `Bearer ${auth}`)
    .send({
      fullName: 'Amina Yusuf',
      contactEmail: 'amina@example.com',
      phoneNumber: '+254700000001',
      role: 'Manager',
      salary: 60000,
    });
  assert.equal(member.status, 201, JSON.stringify(member.body));
  assert.ok(member.body.businessId, 'team members carry the tenant id');

  const location = await request(app)
    .post('/api/locations')
    .set('Authorization', `Bearer ${auth}`)
    .send({ name: 'Nairobi CBD', address: '1 Kenyatta Ave', city: 'Nairobi', phone: '+254700000002', manager: 'Amina Yusuf' });
  assert.equal(location.status, 201, JSON.stringify(location.body));

  const service = await request(app)
    .post('/api/services')
    .set('Authorization', `Bearer ${auth}`)
    .send({
      name: 'Braiding',
      price: 2500,
      duration: '90 min',
      locations: [location.body.location._id],
      availableTeamMembers: [member.body._id],
    });
  assert.equal(service.status, 201, JSON.stringify(service.body));

  // The second business sees none of it, and cannot read or delete by id.
  const listTeam = await request(app).get('/api/team').set('Authorization', `Bearer ${other}`);
  assert.deepEqual(listTeam.body, []);

  const readTeam = await request(app).get(`/api/team/${member.body._id}`).set('Authorization', `Bearer ${other}`);
  assert.equal(readTeam.status, 404);

  const listLocations = await request(app).get('/api/locations').set('Authorization', `Bearer ${other}`);
  assert.deepEqual(listLocations.body, []);

  const readLocation = await request(app).get(`/api/locations/${location.body.location._id}`).set('Authorization', `Bearer ${other}`);
  assert.equal(readLocation.status, 404);

  const listServices = await request(app).get('/api/services').set('Authorization', `Bearer ${other}`);
  assert.equal(listServices.body.services.length, 0);

  const delService = await request(app).delete(`/api/services/${service.body.service._id}`).set('Authorization', `Bearer ${other}`);
  assert.equal(delService.status, 404);

  // Referencing another tenant's location is refused, not silently stored.
  const foreignRef = await request(app)
    .post('/api/services')
    .set('Authorization', `Bearer ${other}`)
    .send({ name: 'Stolen refs', price: 10, duration: '10 min', locations: [location.body.location._id] });
  assert.equal(foreignRef.status, 400);
});

test('suppliers and purchase orders are tenant scoped with per-business numbering', async () => {
  const auth = await tokenFor('owner@example.com');
  const other = await tokenFor('intruder@example.com');

  const supplierPayload = { name: 'Bamburi', contact: 'Sales Desk', email: 'sales@bamburi.example', phone: '+254700000003' };
  const supplierA = await request(app).post('/api/purchasing/suppliers').set('Authorization', `Bearer ${auth}`).send(supplierPayload);
  const supplierB = await request(app).post('/api/purchasing/suppliers').set('Authorization', `Bearer ${other}`).send(supplierPayload);
  assert.equal(supplierA.status, 201, JSON.stringify(supplierA.body));
  assert.equal(supplierB.status, 201, 'the same supplier may be registered by two businesses');

  const orderPayload = (supplierId) => ({
    supplier: supplierId,
    // A bogus client totalPrice must be ignored; totals are recomputed server side.
    items: [{ product: 'Cement 50kg', quantity: 10, unitPrice: 650, totalPrice: 1 }],
    expectedDelivery: new Date(Date.now() + 86400000).toISOString(),
    priority: 'high',
  });

  const poA = await request(app).post('/api/purchasing/orders').set('Authorization', `Bearer ${auth}`).send(orderPayload(supplierA.body.supplier._id));
  assert.equal(poA.status, 201, JSON.stringify(poA.body));
  assert.equal(poA.body.purchaseOrder.totalAmount, 6500);
  assert.equal(poA.body.purchaseOrder.orderNumber, 'PO-000001');

  const poB = await request(app).post('/api/purchasing/orders').set('Authorization', `Bearer ${other}`).send(orderPayload(supplierB.body.supplier._id));
  assert.equal(poB.status, 201, JSON.stringify(poB.body));
  assert.equal(poB.body.purchaseOrder.orderNumber, 'PO-000001', 'numbering restarts for each business');

  const read = await request(app).get(`/api/purchasing/orders/${poA.body.purchaseOrder._id}`).set('Authorization', `Bearer ${other}`);
  assert.equal(read.status, 404);

  const approve = await request(app).put(`/api/purchasing/orders/${poA.body.purchaseOrder._id}/approve`).set('Authorization', `Bearer ${other}`);
  assert.equal(approve.status, 404);

  const suppliersA = await request(app).get('/api/purchasing/suppliers').set('Authorization', `Bearer ${auth}`);
  assert.equal(suppliersA.body.length, 1);

  // Using the other business's supplier is refused.
  const cross = await request(app).post('/api/purchasing/orders').set('Authorization', `Bearer ${other}`).send(orderPayload(supplierA.body.supplier._id));
  assert.equal(cross.status, 404);
});

test('wallets are stamped with the tenant and balances stay separate', async () => {
  const auth = await tokenFor('owner@example.com');
  const other = await tokenFor('intruder@example.com');

  const wallet = await request(app).get('/api/wallet').set('Authorization', `Bearer ${auth}`);
  assert.equal(wallet.status, 200, JSON.stringify(wallet.body));
  assert.ok(wallet.body.businessId, 'the wallet carries the tenant id');

  const deposit = await request(app)
    .post('/api/wallet/deposit')
    .set('Authorization', `Bearer ${auth}`)
    .send({ amount: 1500, source: 'bank' });
  assert.equal(deposit.status, 201, JSON.stringify(deposit.body));
  assert.equal(deposit.body.wallet.balance, 1500);

  const otherBalance = await request(app).get('/api/wallet/balance').set('Authorization', `Bearer ${other}`);
  assert.equal(otherBalance.body.balance, 0, 'the second business must not see the deposit');
});

test('unauthenticated calls to protected resources are rejected', async () => {
  const paths = [
    '/api/invoices', '/api/expenses', '/api/products', '/api/orders',
    '/api/financial-summary', '/api/team', '/api/locations', '/api/services',
    '/api/purchasing/orders', '/api/wallet',
  ];
  for (const path of paths) {
    const res = await request(app).get(path);
    assert.equal(res.status, 401, `${path} should be 401`);
  }
});
