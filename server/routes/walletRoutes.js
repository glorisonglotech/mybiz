const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/authMiddleware');
const { requireTenant } = require('../middlewares/tenantMiddleware');
const walletController = require('../controllers/walletController');
const extraController = require('../controllers/extraController');

// Protect all wallet routes and resolve the tenant
router.use(protect, requireTenant);

// Wallet management
router.get('/', walletController.getWallet);
router.get('/balance', walletController.getBalance);
router.get('/transactions', walletController.getWalletTransactions);

// Transaction limits
router.get('/limits', walletController.getLimits);
router.put('/limits', walletController.updateLimits);

// Connected accounts
router.get('/connected-accounts', walletController.getConnectedAccounts);
router.post('/connect-account', walletController.connectAccount);
router.delete('/connected-accounts/:accountId', walletController.disconnectAccount);

// Transactions
router.post('/deposit', walletController.deposit);
router.post('/withdraw', walletController.withdraw);
router.post('/transfer', walletController.transfer);
router.post('/external-transfer', extraController.externalTransfer);
router.post('/invest', extraController.invest);

// Security
router.post('/set-pin', walletController.setPin);
router.post('/verify-pin', walletController.verifyPin);

// Budgets and recurring payments
router.get('/budgets', extraController.getBudgets);
router.get('/recurring', extraController.getRecurring);

router.get('/settings', (req, res) => {
  return res.json({
    transactionNotifications: true,
    emailNotifications: true,
    smsNotifications: false,
    twoFactorAuth: false,
    autoSaveReceipts: true,
    currency: 'KES',
    language: 'en',
    theme: 'auto'
  });
});

router.put('/settings', extraController.updateWalletSettings);

module.exports = router;


