const mongoose = require('mongoose');

const reportScheduleSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', index: true },
    reportId: { type: String, required: true },
    schedule: {
      type: String,
      enum: ['daily', 'weekly', 'monthly'],
      required: true,
    },
    recipients: [{ type: String }],
    format: { type: String, default: 'csv' },
    active: { type: Boolean, default: true },
    nextRunAt: Date,
    lastRunAt: Date,
  },
  { timestamps: true }
);

reportScheduleSchema.index({ userId: 1, reportId: 1, schedule: 1 }, { unique: true });

module.exports = mongoose.model('ReportSchedule', reportScheduleSchema);
