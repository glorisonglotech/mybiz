/**
 * Platform super-admin isolation tests.
 *
 * Verifies the security boundary that keeps platform-level access out of
 * tenant dashboards:
 *   1. Tenant JWTs get 403 on /api/platform/*.
 *   2. platform_admin JWTs cannot call tenant routes directly.
 *   3. Suspending a tenant blocks its API immediately and writes an audit log.
 *   4. Impersonation tokens are 15-minute, tenant-bound and carry impersonatedBy.
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'platform-test-secret';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { createApp } = require('../app');
const User = require('../models/user');
const Business = require('../models/business');
const PlatformAuditLog = require('../models/platformAuditLog');

let mongod;
let app;

const EXTERNAL_MONGO = process.env.MONGO_TEST_URI;

const registerTenant = async (email) => {
  const res = await request(app)
    .post('/api/auth/register')
    .send({ name: 'Tenant Owner', email, password: 'Sup3rSecret!', businessName: 'Tenant Biz' });
  assert.equal(res.status, 201);
  return res.body;
};

const createPlatformAdmin = async (email) => {
  const user = await User.create({
    name: 'Platform Admin',
    email,
    password: await bcrypt.hash('PlatformSecret!', 12),
    role: 'platform_admin',
    isActive: true,
    accountStatus: 'active',
  });
  return user;
};

const platformLogin = async (email, password = 'PlatformSecret!') => {
  const res = await request(app)
    .post('/api/platform/auth/login')
    .send({ email, password });
  assert.equal(res.status, 200, `platform login failed: ${JSON.stringify(res.body)}`);
  return res.body;
};

test.before(async () => {
  if (EXTERNAL_MONGO) {
    await mongoose.connect(EXTERNAL_MONGO);
    await mongoose.connection.dropDatabase();
    await mongoose.connection.syncIndexes();
  } else {
    mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 120000 } });
    await mongoose.connect(mongod.getUri('mybiz_platform_test'));
  }
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  app = createApp();
});

test.after(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
  setTimeout(() => process.exit(process.exitCode || 0), 300).unref();
});

test('platform login issues a platform_admin scoped token', async () => {
  await createPlatformAdmin('root@platform.test');
  const { token, user } = await platformLogin('root@platform.test');

  const decoded = jwt.verify(token, process.env.JWT_SECRET);
  assert.equal(decoded.scope, 'platform_admin');
  assert.equal(decoded.tenantId, null);
  assert.equal(user.role, 'platform_admin');
});

test('tenant admin JWT receives 403 on /api/platform/*', async () => {
  const tenant = await registerTenant('tenant-admin@example.com');
  const res = await request(app)
    .get('/api/platform/overview')
    .set('Authorization', `Bearer ${tenant.token}`);

  assert.equal(res.status, 403);
});

test('platform_admin JWT cannot bypass tenantMiddleware without impersonation', async () => {
  const { token } = await platformLogin('root@platform.test');
  const res = await request(app)
    .get('/api/products')
    .set('Authorization', `Bearer ${token}`);

  assert.equal(res.status, 403);
  assert.equal(res.body.code, 'PLATFORM_SCOPE_REQUIRED');
});

test('suspending a tenant blocks its API immediately and writes an audit log', async () => {
  const tenant = await registerTenant('suspend-me@example.com');
  const businessId = tenant.business.id;
  const { token: platformToken } = await platformLogin('root@platform.test');

  // Sanity: tenant works before suspension.
  const before = await request(app)
    .get('/api/products')
    .set('Authorization', `Bearer ${tenant.token}`);
  assert.notEqual(before.status, 403);

  const suspend = await request(app)
    .patch(`/api/platform/tenants/${businessId}/status`)
    .set('Authorization', `Bearer ${platformToken}`)
    .send({ status: 'suspended', reason: 'Chargeback abuse' });
  assert.equal(suspend.status, 200);

  const after = await request(app)
    .get('/api/products')
    .set('Authorization', `Bearer ${tenant.token}`);
  assert.equal(after.status, 403);
  assert.equal(after.body.code, 'TENANT_SUSPENDED');

  const audit = await PlatformAuditLog.findOne({
    action: 'tenant.status_change',
    targetTenantId: businessId,
  });
  assert.ok(audit, 'expected a PlatformAuditLog entry');
  assert.equal(audit.metadata.to, 'suspended');
  assert.equal(audit.reason, 'Chargeback abuse');

  // Restore for other tests.
  await request(app)
    .patch(`/api/platform/tenants/${businessId}/status`)
    .set('Authorization', `Bearer ${platformToken}`)
    .send({ status: 'active', reason: 'Test cleanup' });
});

test('impersonation token expires in 15 minutes and carries impersonatedBy', async () => {
  const tenant = await registerTenant('impersonate-me@example.com');
  const businessId = tenant.business.id;
  const { token: platformToken } = await platformLogin('root@platform.test');

  const res = await request(app)
    .post(`/api/platform/tenants/${businessId}/impersonate`)
    .set('Authorization', `Bearer ${platformToken}`)
    .send({ readOnly: true, reason: 'Support ticket #42' });
  assert.equal(res.status, 200);

  const decoded = jwt.verify(res.body.token, process.env.JWT_SECRET);
  assert.ok(decoded.impersonatedBy, 'impersonatedBy claim missing');
  assert.equal(decoded.tenantId, businessId);
  assert.equal(decoded.readOnly, true);
  assert.ok(decoded.exp - decoded.iat <= 15 * 60, 'token lifetime exceeds 15 minutes');
  assert.ok(decoded.exp - decoded.iat >= 14 * 60, 'token lifetime shorter than expected');

  // The impersonation token can read tenant data but cannot mutate (readOnly).
  const read = await request(app)
    .get('/api/products')
    .set('Authorization', `Bearer ${res.body.token}`);
  assert.equal(read.status, 200);

  const write = await request(app)
    .post('/api/products')
    .set('Authorization', `Bearer ${res.body.token}`)
    .send({ name: 'Should Fail', price: 1, stock: 1 });
  assert.equal(write.status, 403);
  assert.equal(write.body.code, 'IMPERSONATION_READ_ONLY');
});
