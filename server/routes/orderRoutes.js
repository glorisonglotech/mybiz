const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/authMiddleware');
const { requireTenant } = require('../middlewares/tenantMiddleware');
const {
  createOrder,
  updateOrder,
  updateOrderStatus,
  deleteOrder,
  getAllOrders,
  getOrderById,
} = require('../controllers/orderController');
const orderPaymentController = require('../controllers/orderPaymentController');

router.use(protect, requireTenant);

router.get('/', getAllOrders);
router.get('/:id/payment-status', orderPaymentController.getPaymentStatus);
router.post('/:id/pay/mpesa', orderPaymentController.initiateMpesaPayment);
router.post('/:id/pay/cash', orderPaymentController.selectCashOnDelivery);
router.post('/:id/pay/paypal/create', orderPaymentController.createPayPalPayment);
router.post('/:id/pay/paypal/capture', orderPaymentController.capturePayPalPayment);
router.put('/:id/status', updateOrderStatus);
router.get('/:id', getOrderById);
router.put('/:id', updateOrder);
router.post('/', createOrder);
router.delete('/:id', deleteOrder);

module.exports = router;
