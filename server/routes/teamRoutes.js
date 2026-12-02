const express = require('express');
const { protect } = require('../middlewares/authMiddleware');
const { requireTenant, requireBusinessRole } = require('../middlewares/tenantMiddleware');
const router = express.Router();
const {
  createTeamMember,
  getAllTeamMembers,
  getTeamStats,
  getTeamMemberById,
  updateTeamMember,
  deleteTeamMember,
} = require('../controllers/teamController');

router.use(protect, requireTenant);

// Statistics must be declared before /:id so it is not treated as an id.
router.get('/stats', getTeamStats);

router.get('/', getAllTeamMembers);

router.post('/', requireBusinessRole(['super_admin', 'admin', 'manager']), createTeamMember);
router.put('/:id', requireBusinessRole(['super_admin', 'admin', 'manager']), updateTeamMember);
router.delete('/:id', requireBusinessRole(['super_admin', 'admin', 'manager']), deleteTeamMember);

router.get('/:id', getTeamMemberById);

module.exports = router;
