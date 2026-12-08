const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    businessId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      index: true,
    },
    type: {
      type: String,
      enum: ['success', 'warning', 'error', 'info', 'payment', 'order', 'user', 'system'],
      default: 'info',
    },
    category: String,
    title: { type: String, required: true },
    message: String,
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
    link: String,
    read: { type: Boolean, default: false, index: true },
    readAt: Date,
  },
  { timestamps: true }
);

notificationSchema.index({ userId: 1, read: 1, createdAt: -1 });

notificationSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc, ret) => {
    ret.id = String(ret._id);
    return ret;
  },
});

module.exports = mongoose.model('Notification', notificationSchema);
