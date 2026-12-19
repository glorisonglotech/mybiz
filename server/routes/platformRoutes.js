const express = require('express');
const router = express.Router();
const controller = require('../controllers/platformController');
const { platformAdminMiddleware } = require('../middlewares/platformAdminMiddleware');

// Public: dedicated platform-admin login (rate limited in app.js).
router.post('/auth/login', controller.login);

// Everything below requires a platform_admin scoped JWT.
router.use(platformAdminMiddleware);

router.get('/overview', controller.overview);
router.get('/tenants', controller.listTenants);
router.patch('/tenants/:tenantId/status', controller.updateTenantStatus);
router.patch('/tenants/:tenantId/subscription', controller.updateTenantSubscription);
router.post('/tenants/:tenantId/impersonate', controller.impersonate);
router.get('/payments/daraja-logs', controller.listDarajaLogs);
router.post('/payments/daraja-logs/:id/requery', controller.requeryDarajaLog);
router.get('/audit-logs', controller.listAuditLogs);

module.exports = router;
