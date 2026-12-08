const mongoose = require("mongoose");

const customerSchema = new mongoose.Schema(
  {
    // Tenant that owns this customer record
    businessId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      index: true
    },
    // Basic Information
    name: { 
      type: String, 
      required: [true, 'Name is required'] 
    },
    email: { 
      type: String, 
      required: [true, 'Email is required'], 
      unique: true,
      lowercase: true,
      trim: true
    },
    phone: { 
      type: String,
      trim: true
    },
    password: { 
      type: String, 
      required: [true, 'Password is required'] 
    },

    // Referral Information - Links customer to the user who invited them
    invitedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Customer must be linked to a referring user'],
      index: true
    },
    
    // Store the invite code used during registration
    usedInviteCode: {
      type: String,
      required: true
    },

    // Customer Profile
    address: {
      street: String,
      city: String,
      state: String,
      country: String,
      zipCode: String
    },

    // Preferences
    preferences: {
      newsletter: { type: Boolean, default: true },
      smsNotifications: { type: Boolean, default: false },
      emailNotifications: { type: Boolean, default: true }
    },

    // Account Status
    isActive: { 
      type: Boolean, 
      default: true 
    },

    // Where the record came from. POS quick-add customers are CRM contacts
    // without a storefront login (their password is an unguessable random).
    source: {
      type: String,
      enum: ['storefront', 'pos', 'import'],
      default: 'storefront',
      index: true
    },
    lastPurchaseAt: Date,
    notes: { type: String, trim: true, maxlength: 1000 },
    
    isEmailVerified: { 
      type: Boolean, 
      default: false 
    },

    lastLogin: Date,

    // Shopping History (for future use)
    totalOrders: { 
      type: Number, 
      default: 0 
    },
    
    totalSpent: { 
      type: Number, 
      default: 0 
    },

    // Password Reset
    resetPasswordToken: String,
    resetPasswordExpires: Date,

    // Email Verification
    emailVerificationToken: String,
    emailVerificationExpires: Date
  },
  { 
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
  }
);

// Index for efficient queries
customerSchema.index({ invitedBy: 1, email: 1 });
customerSchema.index({ usedInviteCode: 1 });
customerSchema.index({ businessId: 1, name: 1 });
customerSchema.index({ businessId: 1, phone: 1 });

// Virtual for orders
customerSchema.virtual('orders', {
  ref: 'Order',
  localField: '_id',
  foreignField: 'customer'
});

module.exports = mongoose.model("Customer", customerSchema);
