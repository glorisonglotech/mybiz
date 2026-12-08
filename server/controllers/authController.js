// backend/controllers/authController.js
const User = require('../models/user');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { activityLogger } = require('../services/activityLogger');
const { emailService } = require('../config/email');
const Business = require('../models/business');
const { validateSubdomain, tenantUrl } = require('../services/subdomains');

const generateToken = (userId) => {
  return jwt.sign({ id: userId }, process.env.JWT_SECRET, {
    expiresIn: '7d'
  });
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// @desc    Register a new user and provision their business (tenant)
// @route   POST /api/auth/register
// @access  Public
exports.registerUser = async (req, res) => {
  try {
    const { name, email, password, phone, businessName, clientType = 'individual', subdomain } = req.body;

    const normalizedEmail = String(email || '').trim().toLowerCase();
    const displayName = String(name || '').trim();

    if (!displayName) {
      return res.status(400).json({ message: 'Name is required' });
    }
    if (!EMAIL_PATTERN.test(normalizedEmail)) {
      return res.status(400).json({ message: 'A valid email address is required' });
    }
    if (typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({ message: 'Password must be at least 8 characters long' });
    }

    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) return res.status(409).json({ message: 'An account with this email already exists' });

    const hashedPassword = await bcrypt.hash(password, 12);
    const { setDefaultPermissions } = require('../middlewares/roleMiddleware');

    // SECURITY: the role is never taken from the request body.
    // A self-service signup creates the OWNER of a new business, nothing more.
    const role = 'admin';

    const user = await User.create({
      name: displayName,
      email: normalizedEmail,
      password: hashedPassword,
      phone,
      businessName: businessName ? String(businessName).trim() : undefined,
      role,
      clientType,
      permissions: setDefaultPermissions(role),
      accountStatus: 'active',
      verificationStatus: { email: false, phone: false, business: false }
    });

    // Each signup gets its own isolated tenant with a unique subdomain.
    const { ensureBusinessForUser } = require('../services/tenancy');
    let business;
    try {
      business = await ensureBusinessForUser(user, { preferredSubdomain: subdomain });
    } catch (error) {
      if (error.status === 400 || error.status === 409) {
        // The account exists but the chosen address is unusable; release the
        // email so signup can be retried with another subdomain.
        await User.deleteOne({ _id: user._id });
        return res.status(error.status).json({ message: error.message, code: error.code });
      }
      throw error;
    }

    const token = generateToken(user._id);

    const userResponse = {
      id: user._id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      businessName: business.name,
      businessId: business._id,
      role: user.role,
      clientType: user.clientType,
      permissions: user.permissions,
      accountStatus: user.accountStatus
    };

    res.status(201).json({
      user: userResponse,
      business: {
        id: business._id,
        name: business.name,
        currency: business.currency,
        subdomain: business.subdomain,
        url: tenantUrl(business.subdomain),
      },
      token,
      message: 'Registration successful'
    });
  } catch (error) {
    console.error('Registration failed:', error.message);
    res.status(500).json({ message: 'Registration failed' });
  }
};

// @desc    Login user
// @route   POST /api/auth/login
exports.loginUser = async (req, res) => {
  try {
    const { email, password } = req.body;

    const user = await User.findOne({ email })
      .populate('assignedAdmin', 'name email')
      .populate('managedClients', 'name email businessName');

    if (!user) return res.status(401).json({ message: 'Invalid credentials' });

    // Check if account is active
    if (user.accountStatus !== 'active') {
      return res.status(403).json({
        message: 'Account is not active',
        accountStatus: user.accountStatus
      });
    }

    // Login must never leak whether the email exists with a 404 vs 401 split
    // for accounts that are inactive; both paths fail closed.

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      // Log failed login attempt
      await activityLogger.logLogin(user._id, req, false, 'Invalid credentials');
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    // Update last login
    user.lastLogin = new Date();
    await user.save();

    const token = generateToken(user._id);

    // Get user permissions
    const { getUserPermissions } = require('../middlewares/roleMiddleware');
    const permissions = getUserPermissions(user);

    // Log successful login
    await activityLogger.logLogin(user._id, req, true);

    res.status(200).json({
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        businessName: user.businessName,
        role: user.role,
        clientType: user.clientType,
        permissions,
        accountStatus: user.accountStatus,
        businessId: user.businessId,
        assignedAdmin: user.assignedAdmin,
        managedClients: user.managedClients,
        lastLogin: user.lastLogin
      },
      token,
      message: 'Login successful'
    });
  } catch (error) {
    res.status(500).json({ message: 'Login failed', error: error.message });
  }
};

// @desc    Get current user profile
// @route   GET /api/auth/profile
// @access  Private
exports.getProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user.id)
      .select('-password')
      .populate('assignedAdmin', 'name email phone')
      .populate('managedClients', 'name email businessName clientType');

    if (!user) return res.status(404).json({ message: 'User not found' });

    // Get user permissions
    const { getUserPermissions } = require('../middlewares/roleMiddleware');
    const permissions = getUserPermissions(user);

    res.status(200).json({
      ...user.toObject(),
      permissions
    });
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch profile', error: error.message });
  }
};

// @desc    Update user role (admin only)
// @route   PUT /api/auth/users/:id/role
// @access  Private (Admin)
exports.updateUserRole = async (req, res) => {
  try {
    const { role, permissions } = req.body;
    const userId = req.params.id;

    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ message: 'User not found' });

    // Update role and permissions
    user.role = role;
    if (permissions) {
      user.permissions = { ...user.permissions, ...permissions };
    } else {
      // Set default permissions for new role
      const { setDefaultPermissions } = require('../middlewares/roleMiddleware');
      user.permissions = setDefaultPermissions(role);
    }

    await user.save();

    res.status(200).json({
      message: 'User role updated successfully',
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        permissions: user.permissions
      }
    });
  } catch (error) {
    res.status(500).json({ message: 'Failed to update user role', error: error.message });
  }
};

// @desc    Assign admin to client
// @route   PUT /api/auth/clients/:id/assign-admin
// @access  Private (Super Admin)
exports.assignAdminToClient = async (req, res) => {
  try {
    const { adminId } = req.body;
    const clientId = req.params.id;

    const [client, admin] = await Promise.all([
      User.findById(clientId),
      User.findById(adminId)
    ]);

    if (!client) return res.status(404).json({ message: 'Client not found' });
    if (!admin) return res.status(404).json({ message: 'Admin not found' });

    if (client.role !== 'client') {
      return res.status(400).json({ message: 'User is not a client' });
    }

    if (!['admin', 'super_admin'].includes(admin.role)) {
      return res.status(400).json({ message: 'User is not an admin' });
    }

    // Update client's assigned admin
    client.assignedAdmin = adminId;
    await client.save();

    // Add client to admin's managed clients
    if (!admin.managedClients.includes(clientId)) {
      admin.managedClients.push(clientId);
      await admin.save();
    }

    res.status(200).json({
      message: 'Admin assigned to client successfully',
      client: {
        id: client._id,
        name: client.name,
        email: client.email,
        assignedAdmin: {
          id: admin._id,
          name: admin.name,
          email: admin.email
        }
      }
    });
  } catch (error) {
    res.status(500).json({ message: 'Failed to assign admin', error: error.message });
  }
};

// @desc    Request password reset
// @route   POST /api/auth/forgot-password
// @access  Public
// @desc    Get the caller's business (tenant) profile
// @route   GET /api/auth/business
exports.getBusinessProfile = async (req, res) => {
  try {
    const business = req.business;
    if (!business) return res.status(404).json({ message: 'Business not found' });
    res.json({ business });
  } catch (error) {
    console.error('Failed to load business profile:', error.message);
    res.status(500).json({ message: 'Failed to load business profile' });
  }
};

// @desc    Update the caller's business settings (owner/admin only)
// @route   PUT /api/auth/business
exports.updateBusinessProfile = async (req, res) => {
  try {
    const business = req.business;
    if (!business) return res.status(404).json({ message: 'Business not found' });

    const isOwner = String(business.ownerId) === String(req.user._id);
    if (!isOwner && !['super_admin', 'admin'].includes(req.user.role)) {
      return res.status(403).json({ message: 'Only the business owner can change these settings' });
    }

    const editable = [
      'name', 'email', 'phone', 'address', 'city', 'country',
      'kraPin', 'logoUrl', 'currency', 'timezone', 'locale',
      'taxRate', 'taxLabel', 'taxEnabled', 'onboardingCompleted'
    ];

    for (const field of editable) {
      if (req.body[field] !== undefined) business[field] = req.body[field];
    }

    if (req.body.subdomain !== undefined) {
      const desired = String(req.body.subdomain || '').trim().toLowerCase();
      if (desired !== business.subdomain) {
        const problem = validateSubdomain(desired);
        if (problem) return res.status(400).json({ message: problem });
        const taken = await Business.exists({ subdomain: desired, _id: { $ne: business._id } });
        if (taken) return res.status(409).json({ message: 'That subdomain is already taken' });
        business.subdomain = desired;
        business.slug = desired;
      }
    }

    if (business.taxRate < 0 || business.taxRate > 100) {
      return res.status(400).json({ message: 'Tax rate must be between 0 and 100' });
    }

    await business.save();
    res.json({ message: 'Business settings saved', business });
  } catch (error) {
    console.error('Failed to update business profile:', error.message);
    res.status(400).json({ message: error.message || 'Failed to update business profile' });
  }
};

// @desc    Request password reset
// @route   POST /api/auth/forgot-password
// @access  Public
exports.forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ message: 'Email is required' });
    }

    const user = await User.findOne({ email });
    if (!user) {
      // Don't reveal if user exists or not for security
      return res.status(200).json({ 
        message: 'If an account with that email exists, a password reset link has been sent.' 
      });
    }

    // Generate reset token
    const resetToken = crypto.randomBytes(32).toString('hex');
    const hashedToken = crypto.createHash('sha256').update(resetToken).digest('hex');

    // Save hashed token and expiration (1 hour)
    user.resetPasswordToken = hashedToken;
    user.resetPasswordExpires = Date.now() + 3600000; // 1 hour
    await user.save();

    // Create reset URL
    const resetUrl = `${process.env.CLIENT_URL || 'http://localhost:5173'}/reset-password?token=${resetToken}`;

    // Send email
    try {
      await emailService.sendMail({
        to: user.email,
        subject: 'Password Reset Request - MyBiz',
        html: `
          <h2>Password Reset Request</h2>
          <p>Hi ${user.name},</p>
          <p>You requested to reset your password. Click the link below to reset it:</p>
          <p><a href="${resetUrl}" style="display: inline-block; padding: 10px 20px; background-color: #16a34a; color: white; text-decoration: none; border-radius: 5px;">Reset Password</a></p>
          <p>Or copy this link: ${resetUrl}</p>
          <p>This link will expire in 1 hour.</p>
          <p>If you didn't request this, please ignore this email.</p>
          <p>Best regards,<br>MyBiz Team</p>
        `
      });

      res.status(200).json({ 
        message: 'If an account with that email exists, a password reset link has been sent.' 
      });
    } catch (emailError) {
      console.error('Error sending reset email:', emailError);
      user.resetPasswordToken = undefined;
      user.resetPasswordExpires = undefined;
      await user.save();
      
      return res.status(500).json({ 
        message: 'Error sending email. Please try again later.' 
      });
    }
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ message: 'Failed to process request', error: error.message });
  }
};

// @desc    Reset password with token
// @route   POST /api/auth/reset-password
// @access  Public
exports.resetPassword = async (req, res) => {
  try {
    const { token, newPassword } = req.body;

    if (!token || !newPassword) {
      return res.status(400).json({ message: 'Token and new password are required' });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters long' });
    }

    // Hash the token from URL
    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');

    // Find user with valid token
    const user = await User.findOne({
      resetPasswordToken: hashedToken,
      resetPasswordExpires: { $gt: Date.now() }
    });

    if (!user) {
      return res.status(400).json({ 
        message: 'Invalid or expired reset token' 
      });
    }

    // Hash new password
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    // Update user password and clear reset token
    user.password = hashedPassword;
    user.resetPasswordToken = undefined;
    user.resetPasswordExpires = undefined;
    await user.save();

    // Send confirmation email
    try {
      await emailService.sendMail({
        to: user.email,
        subject: 'Password Reset Successful - MyBiz',
        html: `
          <h2>Password Reset Successful</h2>
          <p>Hi ${user.name},</p>
          <p>Your password has been successfully reset.</p>
          <p>If you didn't make this change, please contact support immediately.</p>
          <p>Best regards,<br>MyBiz Team</p>
        `
      });
    } catch (emailError) {
      console.error('Error sending confirmation email:', emailError);
    }

    res.status(200).json({ 
      message: 'Password reset successful. You can now login with your new password.' 
    });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ message: 'Failed to reset password', error: error.message });
  }
};
