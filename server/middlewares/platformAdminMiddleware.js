const jwt = require('jsonwebtoken');
const User = require('../models/user');

/**
 * Guards every /api/platform/* route. Requires a JWT whose `scope` claim is
 * exactly "platform_admin" AND whose user still holds the platform_admin role.
 * Tenant tokens (admin/manager/staff/client) are rejected with 403 even when
 * they are valid, which keeps platform access strictly separated.
 */
exports.platformAdminMiddleware = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'No token provided' });
    }

    const token = authHeader.split(' ')[1];
    if (!token) {
      return res.status(401).json({ message: 'No token provided' });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (error) {
      if (error.name === 'TokenExpiredError') {
        return res.status(401).json({ message: 'Token expired' });
      }
      return res.status(401).json({ message: 'Invalid token' });
    }

    if (decoded.scope !== 'platform_admin') {
      return res.status(403).json({ message: 'Platform admin access required' });
    }

    const admin = await User.findById(decoded.id).select('-password');
    if (!admin || admin.role !== 'platform_admin' || admin.isActive === false) {
      return res.status(403).json({ message: 'Platform admin access required' });
    }

    req.platformAdmin = admin;
    req.authPayload = decoded;
    next();
  } catch (error) {
    console.error('Platform admin middleware error:', error.message);
    res.status(500).json({ message: 'Authorization error' });
  }
};
