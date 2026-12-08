const mongoose = require('mongoose');

/**
 * A physical (or logical) cash register at a branch. Sessions are opened
 * against a register so cash can be reconciled at the end of a shift.
 */
const posRegisterSchema = new mongoose.Schema(
  {
    businessId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      required: true,
      index: true,
    },
    locationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Location',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    code: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    defaultFloat: { type: Number, default: 0, min: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

posRegisterSchema.index({ businessId: 1, code: 1 }, { unique: true });
posRegisterSchema.index({ businessId: 1, locationId: 1, status: 1 });

module.exports = mongoose.model('PosRegister', posRegisterSchema);
