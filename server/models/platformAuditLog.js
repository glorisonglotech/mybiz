const mongoose = require('mongoose');

/**
 * Immutable audit trail for every platform-admin action. Written by the
 * platform controller for logins, tenant status/subscription changes,
 * impersonation sessions and payment re-queries.
 */
const platformAuditLogSchema = new mongoose.Schema(
  {
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    actorEmail: { type: String, trim: true, lowercase: true },
    action: {
      type: String,
      required: true,
      enum: [
        'platform.login',
        'tenant.status_change',
        'tenant.subscription_change',
        'tenant.impersonate',
        'payment.daraja_requery',
      ],
      index: true,
    },
    targetTenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      index: true,
    },
    reason: { type: String, trim: true, maxlength: 1000 },
    metadata: { type: mongoose.Schema.Types.Mixed },
    ip: { type: String, trim: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

platformAuditLogSchema.index({ createdAt: -1 });

module.exports = mongoose.model('PlatformAuditLog', platformAuditLogSchema);
