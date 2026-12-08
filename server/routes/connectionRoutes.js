const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/authMiddleware');
const extraController = require('../controllers/extraController');

router.use(protect);

router.get('/', extraController.getConnections);
router.post('/invite', extraController.inviteConnection);
router.post('/:id/connect', extraController.connectUser);
router.delete('/:id', extraController.disconnectUser);

module.exports = router;
