const mongoose = require('mongoose');

const connectionInviteSchema = new mongoose.Schema(
  {
    invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', index: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    message: String,
    status: {
      type: String,
      enum: ['pending', 'accepted', 'declined'],
      default: 'pending',
    },
    token: { type: String, unique: true, sparse: true },
  },
  { timestamps: true }
);

connectionInviteSchema.index({ invitedBy: 1, email: 1 }, { unique: true });

module.exports = mongoose.model('ConnectionInvite', connectionInviteSchema);
