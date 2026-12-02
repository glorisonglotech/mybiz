const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/authMiddleware');
const { requireTenant } = require('../middlewares/tenantMiddleware');
const transactionController = require('../controllers/transactionController');

// Every financial endpoint is authenticated and tenant scoped.
router.use(protect, requireTenant);

router.get('/financial-summary', transactionController.getFinancialSummary);

router.get('/transactions', transactionController.getTransactions);
router.post('/transactions', transactionController.createTransaction);
router.put('/transactions/:id', transactionController.updateTransaction);
router.delete('/transactions/:id', transactionController.deleteTransaction);

module.exports = router;
