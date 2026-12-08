const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/authMiddleware');
const { protectCustomer } = require('../middlewares/customerAuthMiddleware');
const jwt = require('jsonwebtoken');
const controller = require('../controllers/notificationController');

// Dashboard users and signed-in storefront customers both have a bell, so a
// request may carry either kind of token.
const protectEither = (req, res, next) => {
  const header = req.headers.authorization;

  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'No token provided' });
  }

  try {
    const decoded = jwt.verify(header.split(' ')[1], process.env.JWT_SECRET);
    return decoded.type === 'customer'
      ? protectCustomer(req, res, next)
      : protect(req, res, next);
  } catch (error) {
    return res.status(401).json({ message: 'Invalid token' });
  }
};

router.use(protectEither);

router.get('/', controller.list);
router.get('/unread', controller.unread);
router.put('/read-all', controller.markAllRead);
router.put('/:id/read', controller.markRead);
router.delete('/:id', controller.remove);

module.exports = router;
