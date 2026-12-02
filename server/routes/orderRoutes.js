const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/authMiddleware');
const { requireTenant } = require('../middlewares/tenantMiddleware');
const {
  createOrder,
  updateOrder,
  deleteOrder,
  getAllOrders,
  getOrderById,
} = require('../controllers/orderController');

router.use(protect, requireTenant);

router.get('/', getAllOrders);
router.get('/:id', getOrderById);
router.put('/:id', updateOrder);
router.post('/', createOrder);
router.delete('/:id', deleteOrder);

module.exports = router;
