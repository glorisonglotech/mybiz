/**
 * End-to-end API verification suite.
 *
 * Starts the real Express app against an in-memory MongoDB, opens a real HTTP
 * listener, then exercises the commercial journey the platform must never
 * break:
 *
 *   health → five roles sign in → client is refused admin APIs →
 *   product created → order created → stock decremented →
 *   invoice generated → audit log written → Socket.IO room delivery
 *
 * Exit code is 0 only when every check passes.
 *
 *   npm run verify
 *
 * No external database or credentials are required.
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'verify-api-secret';

const http = require('http');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { io: createSocketClient } = require('socket.io-client');

const connectDB = require('../config/db');
const { createApp } = require('../app');
const { initializeSocket } = require('../config/socket');
const User = require('../models/user');
const Product = require('../models/product');
const UserActivity = require('../models/userActivity');
const { setDefaultPermissions } = require('../middlewares/roleMiddleware');

const PASSWORD = 'Ver1fy!Passw0rd';
const results = [];
let mongod;
let server;
let baseUrl;
const sockets = [];

const check = async (name, fn) => {
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail });
    console.log(`✅ ${name}${detail ? ` — ${detail}` : ''}`);
  } catch (error) {
    results.push({ name, ok: false, detail: error.message });
    console.log(`❌ ${name} — ${error.message}`);
  }
};

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

async function api(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  let payload = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch (_) {
      payload = text;
    }
  }
  return { status: response.status, body: payload };
}

const login = async (email) => {
  const res = await api('/api/auth/login', { method: 'POST', body: { email, password: PASSWORD } });
  assert(res.status === 200, `login for ${email} returned ${res.status}`);
  assert(res.body.token, `login for ${email} returned no token`);
  return res.body.token;
};

const createStaffUser = async (email, role, businessId) => {
  await User.create({
    name: `${role} user`,
    email,
    password: await bcrypt.hash(PASSWORD, 10),
    role,
    businessId,
    businessName: 'Verify Business',
    permissions: setDefaultPermissions(role),
    isActive: true,
    accountStatus: 'active',
  });
};

const waitFor = async (predicate, timeoutMs = 8000, intervalMs = 250) => {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return false;
};

async function main() {
  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri('mybiz_verify');
  delete process.env.MONGODB_URI;

  await connectDB();
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));

  const app = createApp();
  server = http.createServer(app);
  initializeSocket(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  console.log(`\nOmniBiz verification against ${baseUrl}\n`);

  let adminToken;
  let businessId;
  let productId;
  let orderId;

  await check('GET /api/health reports a connected database', async () => {
    const res = await api('/api/health');
    assert(res.status === 200, `expected 200, got ${res.status}`);
    assert(res.body.status === 'ok', `status was ${res.body.status}`);
    assert(res.body.database.isConnected === true, 'database not connected');
    return `${res.body.environment} mode`;
  });

  await check('signup provisions a tenant and cannot self-assign super_admin', async () => {
    const res = await api('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Verify Owner',
        email: 'owner@verify.test',
        password: PASSWORD,
        businessName: 'Verify Business',
        role: 'super_admin',
      },
    });
    assert(res.status === 201, `expected 201, got ${res.status}: ${JSON.stringify(res.body)}`);
    assert(res.body.user.role === 'admin', `role escalated to ${res.body.user.role}`);
    assert(res.body.business?.id, 'no business provisioned');
    businessId = res.body.business.id;
    return `business ${businessId}`;
  });

  await check('all five roles can authenticate', async () => {
    await createStaffUser('manager@verify.test', 'manager', businessId);
    await createStaffUser('staff@verify.test', 'staff', businessId);
    await createStaffUser('client@verify.test', 'client', businessId);
    await createStaffUser('root@verify.test', 'super_admin', businessId);

    adminToken = await login('owner@verify.test');
    const tokens = await Promise.all([
      login('root@verify.test'),
      login('manager@verify.test'),
      login('staff@verify.test'),
      login('client@verify.test'),
    ]);
    assert(tokens.every(Boolean), 'a role failed to authenticate');
    return 'super_admin, admin, manager, staff, client';
  });

  await check('client role is refused a business-admin API with 403', async () => {
    const clientToken = await login('client@verify.test');
    const res = await api('/api/team', {
      method: 'POST',
      token: clientToken,
      body: { fullName: 'Should Fail', contactEmail: 'x@verify.test', phoneNumber: '+254700000000', role: 'Staff', salary: 1 },
    });
    assert(res.status === 403, `expected 403, got ${res.status}`);
    return 'POST /api/team → 403';
  });

  await check('team statistics endpoint returns tenant aggregates', async () => {
    const res = await api('/api/team/stats', { token: adminToken });
    assert(res.status === 200, `expected 200, got ${res.status}`);
    assert(typeof res.body.totalEmployees === 'number', 'totalEmployees missing');
    assert(Array.isArray(res.body.departments), 'departments missing');
    return `employees ${res.body.totalEmployees}`;
  });

  await check('unauthenticated access to tenant data is rejected', async () => {
    for (const path of ['/api/products', '/api/orders', '/api/invoices', '/api/team']) {
      const res = await api(path);
      assert(res.status === 401, `${path} returned ${res.status}`);
    }
    return '401 on all protected collections';
  });

  await check('admin can create a product', async () => {
    const res = await api('/api/products', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Cement 50kg',
        sku: 'VERIFY-CEM-50',
        category: 'Building',
        stockQuantity: 10,
        reorderLevel: 3,
        price: 650,
        supplierName: 'Bamburi',
        description: 'Verification product',
      },
    });
    assert(res.status === 201, `expected 201, got ${res.status}: ${JSON.stringify(res.body)}`);
    const list = await api('/api/products', { token: adminToken });
    const product = (list.body || []).find((row) => row.sku === 'VERIFY-CEM-50');
    assert(product, 'product missing from list');
    assert(product.stockQuantity === 10, `stock was ${product.stockQuantity}`);
    productId = product._id;
    return productId;
  });

  let orderNumber;

  await check('admin can create an order priced from the catalogue', async () => {
    // The server ignores client-supplied totals, status and payment state.
    const res = await api('/api/orders', {
      method: 'POST',
      token: adminToken,
      body: {
        customer: { name: 'Wanjiku', email: 'wanjiku@verify.test', phone: '+254711111111' },
        items: [{ productId, quantity: 3 }],
      },
    });
    assert(res.status === 201, `expected 201, got ${res.status}: ${JSON.stringify(res.body)}`);
    orderId = res.body._id;
    orderNumber = res.body.orderId;
    assert(orderNumber, 'no order number generated');
    assert(res.body.status === 'Pending', `status was ${res.body.status}`);
    assert(res.body.paymentStatus === 'Pending', `paymentStatus was ${res.body.paymentStatus}`);
    assert(res.body.total > 0, 'server did not compute a total');
    return `${orderNumber} total ${res.body.total}`;
  });

  await check('marking the order paid deducts stock atomically', async () => {
    const res = await api(`/api/orders/${orderId}/status`, {
      method: 'PUT',
      token: adminToken,
      body: { paymentStatus: 'Paid' },
    });
    assert(res.status === 200, `expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
    assert(res.body.paymentStatus === 'Paid', `paymentStatus was ${res.body.paymentStatus}`);

    const product = await Product.findById(productId);
    assert(product, 'product disappeared');
    assert(product.stockQuantity === 7, `expected stock 7, got ${product.stockQuantity}`);
    return `stock 10 → ${product.stockQuantity}`;
  });

  await check('invoice generation allocates a number and computes VAT server-side', async () => {
    const res = await api('/api/invoices', {
      method: 'POST',
      token: adminToken,
      body: {
        customerName: 'Wanjiku Hardware',
        clientEmail: 'wanjiku@verify.test',
        items: [
          { description: 'Cement 50kg', quantity: 2, unitPrice: 650 },
          { description: 'Binding wire', quantity: 3, unitPrice: 320.5 },
        ],
        discountAmount: 100,
        taxRate: 16,
      },
    });
    assert(res.status === 201, `expected 201, got ${res.status}: ${JSON.stringify(res.body)}`);
    const invoice = res.body.invoice;
    assert(invoice, 'no invoice returned');
    assert(/^INV-\d{4}-\d{5}$/.test(invoice.invoiceNumber), `bad number ${invoice.invoiceNumber}`);
    assert(Math.abs(invoice.totalAmount - 2507.34) < 0.005, `total was ${invoice.totalAmount}`);
    return `${invoice.invoiceNumber} = ${invoice.totalAmount}`;
  });

  await check('order creation is written to the audit log', async () => {
    const logged = await waitFor(async () => {
      const count = await UserActivity.countDocuments({ action: 'order_created' });
      return count > 0;
    }, 15000);
    if (!logged) {
      const actions = await UserActivity.distinct('action');
      throw new Error(`no order_created activity was persisted (persisted actions: ${actions.join(', ') || 'none'})`);
    }
    const entry = await UserActivity.findOne({ action: 'order_created' }).sort({ timestamp: -1 });
    assert(entry.description.includes(orderNumber), `unexpected description: ${entry.description}`);
    return entry.action;
  });

  let posSaleId;

  await check('POS bootstrap exposes catalog, tax settings and permissions', async () => {
    const res = await api('/api/pos/bootstrap', { token: adminToken });
    assert(res.status === 200, `expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
    assert(Array.isArray(res.body.products), 'products missing');
    assert(res.body.products.some((row) => String(row._id) === String(productId)), 'created product missing from POS catalog');
    assert(res.body.permissions?.canUsePOS === true, 'canUsePOS missing');
    assert(res.body.settings, 'POS settings missing');
    return `${res.body.products.length} catalog products`;
  });

  await check('client role is refused the POS terminal', async () => {
    const clientToken = await login('client@verify.test');
    const res = await api('/api/pos/bootstrap', { token: clientToken });
    assert(res.status === 403, `expected 403, got ${res.status}`);
    return 'GET /api/pos/bootstrap → 403';
  });

  await check('a cash POS sale computes totals server-side and deducts stock once', async () => {
    const stockBefore = Number((await Product.findById(productId)).stockQuantity);
    const res = await api('/api/pos/sales', {
      method: 'POST',
      token: adminToken,
      body: {
        items: [{ productId: String(productId), quantity: 2 }],
        payments: [{ method: 'cash', amount: 3000 }],
        idempotencyKey: 'verify-pos-sale-1',
      },
    });
    assert(res.status === 201, `expected 201, got ${res.status}: ${JSON.stringify(res.body)}`);
    const sale = res.body.sale;
    posSaleId = sale._id;
    assert(sale.status === 'completed', `sale status ${sale.status}`);
    assert(sale.totalAmount > 0 && sale.paidAmount === sale.totalAmount, 'totals not settled');
    assert(sale.changeAmount >= 0, 'negative change');

    const product = await Product.findById(productId);
    assert(Number(product.stockQuantity) === stockBefore - 2, `stock ${stockBefore} → ${product.stockQuantity}`);
    return `${sale.saleNumber} total ${sale.totalAmount}, change ${sale.changeAmount}`;
  });

  await check('replaying a POS sale idempotency key never double-charges', async () => {
    const res = await api('/api/pos/sales', {
      method: 'POST',
      token: adminToken,
      body: {
        items: [{ productId: String(productId), quantity: 2 }],
        payments: [{ method: 'cash', amount: 3000 }],
        idempotencyKey: 'verify-pos-sale-1',
      },
    });
    assert(res.status === 200, `expected 200, got ${res.status}`);
    assert(res.body.duplicate === true, 'replay was not flagged duplicate');
    return 'duplicate replay returned existing sale';
  });

  await check('POS receipt and reports endpoints return real data', async () => {
    const receipt = await api(`/api/pos/sales/${posSaleId}/receipt`, { token: adminToken });
    assert(receipt.status === 200, `receipt ${receipt.status}`);
    assert(receipt.body.receipt?.totals?.totalAmount > 0, 'receipt totals missing');

    const reports = await api('/api/pos/reports/summary', { token: adminToken });
    assert(reports.status === 200, `reports ${reports.status}`);
    return `receipt ${receipt.body.receipt.receiptNumber || posSaleId}`;
  });

  await check('Socket.IO rejects unauthenticated connections', async () => {
    const anonymous = createSocketClient(baseUrl, {
      transports: ['websocket'],
      reconnection: false,
      timeout: 3000,
    });
    sockets.push(anonymous);

    const outcome = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve('timeout'), 4000);
      anonymous.on('connect', () => {
        clearTimeout(timer);
        resolve('connected');
      });
      anonymous.on('connect_error', (error) => {
        clearTimeout(timer);
        resolve(`rejected: ${error.message}`);
      });
    });
    assert(outcome.startsWith('rejected'), `anonymous socket outcome: ${outcome}`);
    return outcome;
  });

  await check('Socket.IO delivers new_order to another authenticated admin', async () => {
    // Only admins join the 'admins' room, so the receiver must be one too.
    const secondAdminToken = await login('root@verify.test');
    const sender = createSocketClient(baseUrl, { auth: { token: adminToken }, transports: ['websocket'], reconnection: false });
    const receiver = createSocketClient(baseUrl, { auth: { token: secondAdminToken }, transports: ['websocket'], reconnection: false });
    sockets.push(sender, receiver);

    const connected = await Promise.all(
      [sender, receiver].map(
        (socket) =>
          new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('socket connect timeout')), 5000);
            socket.on('connect', () => {
              clearTimeout(timer);
              resolve(true);
            });
            socket.on('connect_error', (error) => {
              clearTimeout(timer);
              reject(error);
            });
          })
      )
    );
    assert(connected.every(Boolean), 'sockets did not connect');

    const received = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('new_order was not delivered')), 5000);
      receiver.on('new_order', (payload) => {
        clearTimeout(timer);
        resolve(payload);
      });
    });

    sender.emit('order_created', { orderNumber: 'ORD-VERIFY-0001', userId: 'verify', total: 1950 });
    const payload = await received;
    assert(payload.orderNumber === 'ORD-VERIFY-0001', 'wrong order in event');
    return `new_order for ${payload.orderNumber}`;
  });

  const failed = results.filter((row) => !row.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length > 0) {
    console.log('\nFailures:');
    failed.forEach((row) => console.log(`  - ${row.name}: ${row.detail}`));
  }

  await teardown();
  process.exit(failed.length > 0 ? 1 : 0);
}

function SocketsClose() {
  sockets.forEach((socket) => {
    try {
      socket.close();
    } catch (_) {
      // already closed
    }
  });
}

/** Closes sockets and keep-alive connections first so close() cannot hang. */
async function teardown() {
  SocketsClose();
  try {
    if (server) {
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  } catch (_) {}
  try {
    await mongoose.disconnect();
  } catch (_) {}
  try {
    if (mongod) await mongod.stop();
  } catch (_) {}
}

main().catch(async (error) => {
  console.error('\n❌ Verification crashed:', error);
  await teardown();
  process.exit(1);
});
