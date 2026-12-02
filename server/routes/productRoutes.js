const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/authMiddleware');
const { requireTenant } = require('../middlewares/tenantMiddleware');
const {
  createProduct,
  getAllProducts,
  getProductById,
  updateProduct,
  deleteProduct,
} = require('../controllers/productController');
const {
  getInventorySummary,
  getStockMovements,
  restockProduct,
} = require('../controllers/inventoryController');

router.use(protect, requireTenant);

// Inventory management routes (must come before /:id routes)
router.get('/inventory/summary', getInventorySummary);
router.get('/inventory/movements', getStockMovements);
router.post('/inventory/restock', restockProduct);

// Product routes
router.get('/', getAllProducts);
router.get('/:id', getProductById);
router.post('/', createProduct);
router.put('/:id', updateProduct);
router.delete('/:id', deleteProduct);

module.exports = router;
