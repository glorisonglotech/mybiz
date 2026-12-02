const express = require('express');
const router = express.Router();
const {
  createInvoice,
  updateInvoice,
  deleteInvoice,
  getAllInvoices,
  getInvoiceById,
  recordPayment,
  markInvoiceAsPaid,
} = require('../controllers/invoiceController');
const { protect } = require('../middlewares/authMiddleware');
const { requireTenant } = require('../middlewares/tenantMiddleware');

// Every invoice route is authenticated AND scoped to the caller's business.
router.use(protect, requireTenant);

router.get('/', getAllInvoices);
router.get('/:id', getInvoiceById);
router.post('/', createInvoice);
router.put('/:id', updateInvoice);
router.put('/:id/payments', recordPayment);
router.put('/:id/mark-paid', markInvoiceAsPaid);
router.delete('/:id', deleteInvoice);

module.exports = router;
