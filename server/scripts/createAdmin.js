/**
 * Bootstraps (or repairs) the first super admin account.
 *
 * Uses the real User and Business models so the created account can actually
 * log in and pass authorization — the previous script defined its own schema
 * with roles ('owner', 'superadmin') that the application enum rejects.
 *
 * Usage:
 *   ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='strong-password' npm run create-admin
 *
 * If ADMIN_EMAIL is omitted it defaults to admin@mybiz.local; if
 * ADMIN_PASSWORD is omitted a random one is generated and printed once.
 */
require('dotenv').config();

const crypto = require('crypto');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const User = require('../models/user');
const Business = require('../models/business');
const { ensureBusinessForUser } = require('../services/tenancy');

const uri =
  process.env.MONGODB_URI ||
  process.env.MONGO_URI ||
  'mongodb://localhost:27017/mybiz';

async function main() {
  const email = (process.env.ADMIN_EMAIL || 'admin@mybiz.local').trim().toLowerCase();
  const name = process.env.ADMIN_NAME || 'Super Admin';
  const providedPassword = process.env.ADMIN_PASSWORD;
  const password = providedPassword || crypto.randomBytes(12).toString('base64url');

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });

  let user = await User.findOne({ email });
  let created = false;

  if (user) {
    user.role = 'super_admin';
    user.isActive = true;
    user.accountStatus = 'active';
    user.verificationStatus = { email: true, phone: true, business: true };
    if (providedPassword) {
      user.password = await bcrypt.hash(providedPassword, 12);
    }
    await user.save();
  } else {
    user = await User.create({
      name,
      email,
      password: await bcrypt.hash(password, 12),
      role: 'super_admin',
      businessName: process.env.ADMIN_BUSINESS || 'MyBiz Platform',
      isActive: true,
      accountStatus: 'active',
      verificationStatus: { email: true, phone: true, business: true },
    });
    created = true;
  }

  // A super admin still needs a tenant so requireTenant can resolve one.
  const business = await ensureBusinessForUser(user);
  if (user.role !== 'super_admin') {
    // ensureBusinessForUser may have written the user document; re-apply.
    await User.updateOne({ _id: user._id }, { $set: { role: 'super_admin' } });
  }

  const platformBusiness = business;
  if (platformBusiness && platformBusiness.name !== (process.env.ADMIN_BUSINESS || 'MyBiz Platform')) {
    // Leave an existing business untouched; only note it.
    console.log(`Tenant: ${platformBusiness.name} (${platformBusiness._id})`);
  }

  console.log('');
  console.log(created ? '✅ Super admin created' : '✅ Super admin updated');
  console.log(`   Email:      ${email}`);
  console.log(`   Role:       super_admin`);
  console.log(`   Tenant:     ${platformBusiness?._id}`);
  if (created && !providedPassword) {
    console.log(`   Password:   ${password}`);
    console.log('   Store this password now; it is not shown again.');
  } else if (providedPassword) {
    console.log('   Password:   (taken from ADMIN_PASSWORD)');
  } else {
    console.log('   Password:   unchanged');
  }
  console.log('');

  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error('❌ Could not create the super admin:', error.message);
  try {
    await mongoose.disconnect();
  } catch (_) {}
  process.exit(1);
});
