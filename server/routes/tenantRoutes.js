const express = require('express');
const router = express.Router();
const tenant = require('../controllers/tenantController');
const { protect } = require('../middlewares/authMiddleware');
const { requireTenant } = require('../middlewares/tenantMiddleware');

router.get('/context', tenant.getContext);
router.get('/check-subdomain', tenant.checkSubdomain);
router.get('/addresses', protect, requireTenant, tenant.getAddresses);

module.exports = router;
