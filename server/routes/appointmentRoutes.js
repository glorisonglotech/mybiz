const express = require('express');
const router = express.Router();
const {
  createAppointment,
  createPublicAppointment,
  getAllAppointments,
  getAppointmentById,
  updateAppointment,
  deleteAppointment,
  confirmAppointment,
  rejectAppointment,
  completeAppointment,
  getAppointmentStats
} = require('../controllers/AppointmentController');
const { protect } = require('../middlewares/authMiddleware');
const { requireTenant } = require('../middlewares/tenantMiddleware');
const { requireRole } = require('../middlewares/roleMiddleware');

// Public appointment creation (for client storefront)
router.post('/public', createPublicAppointment);

router.post('/', protect, requireTenant, createAppointment);


router.get('/', protect, requireTenant, getAllAppointments);


router.get('/:id', protect, requireTenant, getAppointmentById);


router.put('/:id', protect, requireTenant, updateAppointment);


router.delete('/:id', protect, requireTenant, deleteAppointment);

// Admin routes
router.put('/:id/confirm', protect, requireTenant, requireRole(['admin', 'super_admin']), confirmAppointment);
router.put('/:id/reject', protect, requireTenant, requireRole(['admin', 'super_admin']), rejectAppointment);
router.put('/:id/complete', protect, requireTenant, requireRole(['admin', 'super_admin']), completeAppointment);

// Statistics
router.get('/stats/overview', protect, requireTenant, getAppointmentStats);

module.exports = router;
