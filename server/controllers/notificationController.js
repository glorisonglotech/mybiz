const Notification = require('../models/notification');

// Dashboard users and storefront customers both own notifications.
const actorId = (req) => (req.customer || req.user)._id;

exports.list = async (req, res) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 100, 200);
    const filter = { userId: actorId(req) };
    if (req.query.unread === 'true') filter.read = false;

    const notifications = await Notification.find(filter)
      .sort({ createdAt: -1 })
      .limit(limit);

    res.json(notifications);
  } catch (error) {
    console.error('Error listing notifications:', error);
    res.status(500).json({ message: 'Failed to load notifications' });
  }
};

exports.unread = async (req, res) => {
  try {
    const notifications = await Notification.find({ userId: actorId(req), read: false })
      .sort({ createdAt: -1 })
      .limit(100);
    res.json(notifications);
  } catch (error) {
    console.error('Error listing unread notifications:', error);
    res.status(500).json({ message: 'Failed to load notifications' });
  }
};

exports.markRead = async (req, res) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: actorId(req) },
      { $set: { read: true, readAt: new Date() } },
      { new: true }
    );

    if (!notification) return res.status(404).json({ message: 'Notification not found' });
    res.json(notification);
  } catch (error) {
    console.error('Error marking notification as read:', error);
    res.status(500).json({ message: 'Failed to update notification' });
  }
};

exports.markAllRead = async (req, res) => {
  try {
    const result = await Notification.updateMany(
      { userId: actorId(req), read: false },
      { $set: { read: true, readAt: new Date() } }
    );
    res.json({ updated: result.modifiedCount || 0 });
  } catch (error) {
    console.error('Error marking notifications as read:', error);
    res.status(500).json({ message: 'Failed to update notifications' });
  }
};

exports.remove = async (req, res) => {
  try {
    const notification = await Notification.findOneAndDelete({
      _id: req.params.id,
      userId: actorId(req),
    });

    if (!notification) return res.status(404).json({ message: 'Notification not found' });
    res.json({ message: 'Notification deleted' });
  } catch (error) {
    console.error('Error deleting notification:', error);
    res.status(500).json({ message: 'Failed to delete notification' });
  }
};
