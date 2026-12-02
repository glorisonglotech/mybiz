const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/authMiddleware');
const { requireTenant, requireBusinessRole } = require('../middlewares/tenantMiddleware');
const {
  getAllPurchaseOrders,
  getPurchaseOrderById,
  createPurchaseOrder,
  updatePurchaseOrder,
  approvePurchaseOrder,
  deletePurchaseOrder,
  getAllSuppliers,
  createSupplier,
  updateSupplier,
  deleteSupplier
} = require('../controllers/purchasingController');

// Purchase Order Routes
router.use(protect, requireTenant);

const canManagePurchasing = requireBusinessRole(['super_admin', 'admin', 'manager']);

router.get('/orders', getAllPurchaseOrders);
router.get('/orders/:id', getPurchaseOrderById);
router.post('/orders', canManagePurchasing, createPurchaseOrder);
router.put('/orders/:id', canManagePurchasing, updatePurchaseOrder);
router.put('/orders/:id/approve', canManagePurchasing, approvePurchaseOrder);
router.delete('/orders/:id', canManagePurchasing, deletePurchaseOrder);

// Supplier Routes
router.get('/suppliers', getAllSuppliers);
router.post('/suppliers', canManagePurchasing, createSupplier);
router.put('/suppliers/:id', canManagePurchasing, updateSupplier);
router.delete('/suppliers/:id', canManagePurchasing, deleteSupplier);

module.exports = router;

