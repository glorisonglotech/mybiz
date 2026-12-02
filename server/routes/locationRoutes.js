const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/authMiddleware');
const { requireTenant, requireBusinessRole } = require('../middlewares/tenantMiddleware');
const {
  createLocation,
  getAllLocations,
  getLocationById,
  updateLocation,
  deleteLocation,
  getLocationStats,
  seedDefaultLocations
} = require('../controllers/locationController');

router.use(protect, requireTenant);

const canManageLocations = requireBusinessRole(['super_admin', 'admin', 'manager']);

// POST /api/locations/seed - Seed default locations (must come before /:id routes)
router.post('/seed', canManageLocations, seedDefaultLocations);

// GET /api/locations/stats - Get location statistics
router.get('/stats', getLocationStats);

// GET /api/locations - Get all locations
router.get('/', getAllLocations);

// GET /api/locations/:id - Get location by ID
router.get('/:id', getLocationById);

// POST /api/locations - Create new location
router.post('/', canManageLocations, createLocation);

// PUT /api/locations/:id - Update location
router.put('/:id', canManageLocations, updateLocation);

// DELETE /api/locations/:id - Delete location
router.delete('/:id', canManageLocations, deleteLocation);

module.exports = router;
