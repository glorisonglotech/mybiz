const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/authMiddleware');
const { requireTenant } = require('../middlewares/tenantMiddleware');

const {
  createService,
  getServices,
  getServiceById,
  updateService,
  deleteService,
  toggleServiceStatus,
  getServiceCategories,
  bulkCreateServices
} = require('../controllers/serviceController');

// Every service route belongs to the authenticated user's business.
router.use(protect, requireTenant);

router.post('/', createService);
router.get('/', getServices);
router.get('/categories', getServiceCategories);
router.get('/:id', getServiceById);
router.put('/:id', updateService);
router.delete('/:id', deleteService);
router.patch('/:id/toggle', toggleServiceStatus);

router.post('/bulk', bulkCreateServices);

module.exports = router;
