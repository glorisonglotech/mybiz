const Notification = require('../models/notification');

/**
 * Persists a user notification and pushes it to that user's socket room.
 * Notifications must never break the business action that triggered them.
 */
async function createNotification({
  userId,
  businessId,
  type = 'info',
  category,
  title,
  message,
  data = {},
  link,
}) {
  if (!userId || !title) return null;

  let notification;
  try {
    notification = await Notification.create({
      userId,
      businessId,
      type,
      category,
      title,
      message,
      data,
      link,
    });
  } catch (error) {
    console.error('Could not persist notification:', error.message);
    return null;
  }

  try {
    const { getIO } = require('../config/socket');
    getIO()
      .to(`user_${userId}`)
      .emit('notification:new', notification.toJSON());
  } catch (socketError) {
    // Socket server may be unavailable (e.g. in tests); persistence is enough.
  }

  return notification;
}

/**
 * Notifies the business owner and active admin/manager staff of a tenant.
 * Used for storefront customer messages so the whole front-of-house team
 * sees them in their notification bell, not just the account owner.
 */
async function notifyBusinessStaff({
  businessOwnerId,
  excludeUserId,
  businessId,
  type = 'info',
  category,
  title,
  message,
  data = {},
  link,
}) {
  if (!businessOwnerId || !title) return;

  try {
    const User = require('../models/user');
    const owner = await User.findById(businessOwnerId).select('businessId').lean();
    const tenantId = businessId || owner?.businessId || null;
    if (!tenantId) return;

    const members = await User.find({
      businessId: tenantId,
      _id: { $nin: [businessOwnerId, excludeUserId].filter(Boolean) },
      isActive: { $ne: false },
      role: { $in: ['admin', 'manager', 'super_admin'] },
    })
      .select('_id')
      .limit(20)
      .lean();

    const targets = [businessOwnerId, ...members.map((m) => m._id)];
    await Promise.all(
      targets.map((userId) =>
        createNotification({ userId, businessId: tenantId, type, category, title, message, data, link })
      )
    );
  } catch (error) {
    console.error('Could not notify business staff:', error.message);
  }
}

module.exports = { createNotification, notifyBusinessStaff };
