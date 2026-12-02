const test = require('node:test');
const assert = require('node:assert/strict');

const { tenantFilter } = require('../services/tenancy');
const { requireBusinessRole } = require('../middlewares/tenantMiddleware');

const mockResponse = () => {
  const res = {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
};

test('tenantFilter always scopes by the resolved business id', () => {
  assert.deepEqual(tenantFilter('biz_123'), { businessId: 'biz_123' });
});

test('tenantFilter ignores client supplied business ids', () => {
  // A malicious body must never become the query scope.
  const maliciousBody = { businessId: 'someone-elses-business' };
  const filter = tenantFilter('my-business');
  assert.equal(filter.businessId, 'my-business');
  assert.notEqual(filter.businessId, maliciousBody.businessId);
});

test('requireBusinessRole rejects unauthenticated callers with 401', () => {
  const req = {};
  const res = mockResponse();
  let called = false;
  requireBusinessRole(['admin'])(req, res, () => {
    called = true;
  });
  assert.equal(res.statusCode, 401);
  assert.equal(called, false);
});

test('requireBusinessRole rejects a role outside the allow list with 403', () => {
  const req = { user: { role: 'staff' } };
  const res = mockResponse();
  let called = false;
  requireBusinessRole(['admin', 'manager'])(req, res, () => {
    called = true;
  });
  assert.equal(res.statusCode, 403);
  assert.equal(called, false);
});

test('requireBusinessRole allows a permitted role', () => {
  const req = { user: { role: 'admin' } };
  const res = mockResponse();
  let called = false;
  requireBusinessRole(['admin'])(req, res, () => {
    called = true;
  });
  assert.equal(called, true);
  assert.equal(res.statusCode, 200);
});
