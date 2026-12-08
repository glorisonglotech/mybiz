const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/authMiddleware');
const { requireTenant } = require('../middlewares/tenantMiddleware');
const transactionController = require('../controllers/transactionController');

// This router is mounted at /api, so auth must only apply to its own routes.
// A router-level guard here would reject every /api/* route that is mounted
// after it (public storefront, customer auth, notifications, ...).
const financialAuth = [protect, requireTenant];

router.get('/financial-summary', financialAuth, transactionController.getFinancialSummary);

router.get('/transactions', financialAuth, transactionController.getTransactions);
router.post('/transactions', financialAuth, transactionController.createTransaction);
router.put('/transactions/:id', financialAuth, transactionController.updateTransaction);
router.delete('/transactions/:id', financialAuth, transactionController.deleteTransaction);

module.exports = router;
