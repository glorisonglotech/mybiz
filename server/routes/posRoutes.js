const express = require('express');
const router = express.Router();

const { protect } = require('../middlewares/authMiddleware');
const { requireTenant, requirePosPermission } = require('../middlewares/tenantMiddleware');
const pos = require('../controllers/posController');

// Safaricom calls this endpoint without a session; it is verified by matching
// the CheckoutRequestID and amount, never by trusting the payload.
router.post('/mpesa/callback', pos.mpesaCallback);

// Everything below is tenant scoped and requires a signed-in staff account.
router.use(protect, requireTenant);

const canSell = requirePosPermission('canUsePOS');

router.get('/bootstrap', canSell, pos.getBootstrap);
router.get('/catalog', canSell, pos.getCatalog);
router.get('/products/search', canSell, pos.searchProducts);
router.get('/products/barcode/:code', canSell, pos.lookupBarcode);
router.post(
  '/products/barcode',
  requirePosPermission('canManagePOSRegisters'),
  pos.assignBarcode
);

// Sales
router.post('/sales', canSell, pos.createSale);
router.post('/sales/sync', canSell, pos.syncSales);
router.get('/sales', canSell, pos.listSales);
router.get('/sales/:id', canSell, pos.getSale);
router.post('/sales/:id/void', requirePosPermission('canRefundPOS'), pos.voidSale);
router.post('/sales/:id/refund', requirePosPermission('canRefundPOS'), pos.refundSale);
router.get('/sales/:id/receipt', canSell, pos.getReceipt);
router.get('/sales/:id/receipt.pdf', canSell, pos.downloadReceiptPdf);
router.post('/sales/:id/reprint', canSell, pos.reprintReceipt);

// M-Pesa
router.post('/sales/:id/mpesa', canSell, pos.initiateMpesa);
router.get('/mpesa/payments', canSell, pos.listMpesaPayments);
router.get('/mpesa/payments/:id', canSell, pos.getMpesaPayment);
router.post(
  '/mpesa/payments/:id/reconcile',
  requirePosPermission('canViewPOSReports'),
  pos.reconcileMpesa
);

// Registers and shifts
router.get('/registers', canSell, pos.listRegisters);
router.post('/registers', requirePosPermission('canManagePOSRegisters'), pos.createRegister);
router.put('/registers/:id', requirePosPermission('canManagePOSRegisters'), pos.updateRegister);

router.get('/sessions', canSell, pos.listSessions);
router.get('/sessions/current', canSell, pos.currentSessions);
router.post('/sessions/open', canSell, pos.openSession);
router.get('/sessions/:id', canSell, pos.getSession);
router.post('/sessions/:id/close', canSell, pos.closeSession);
router.post('/sessions/:id/movements', canSell, pos.sessionMovement);

// Inventory integration
router.get('/inventory/levels', canSell, pos.getLevels);
router.put(
  '/inventory/levels',
  requirePosPermission('canManagePOSRegisters'),
  pos.setLevel
);
router.get('/inventory/movements', canSell, pos.stockMovements);

// Settings
router.get('/settings', canSell, pos.getSettings);
router.put(
  '/settings',
  requirePosPermission('canManagePOSSettings'),
  pos.updateSettings
);

// Reports and audit
router.get('/reports/summary', requirePosPermission('canViewPOSReports'), pos.reportsSummary);
router.get('/audit', requirePosPermission('canViewPOSReports'), pos.listAudit);

// Customers (CRM)
router.get('/customers', canSell, pos.listCustomers);
router.post('/customers', canSell, pos.createCustomer);
router.get('/customers/:id/history', canSell, pos.customerHistory);

module.exports = router;
