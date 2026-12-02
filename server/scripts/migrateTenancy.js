#!/usr/bin/env node
/**
 * One-off migration: give every legacy user a Business (tenant) and backfill
 * `businessId` on existing business documents.
 *
 * Safe to re-run: it only touches documents that are missing a businessId.
 *
 * Usage:
 *   node scripts/migrateTenancy.js --dry-run
 *   node scripts/migrateTenancy.js
 */
require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../config/db');

const User = require('../models/user');
const Business = require('../models/business');
const Product = require('../models/product');
const Order = require('../models/order');
const Customer = require('../models/customer');
const Expense = require('../models/expense');
const Transaction = require('../models/transaction');
const Invoice = require('../models/invoice');
const TeamMember = require('../models/team');
const Location = require('../models/location');
const Service = require('../models/service');
const Wallet = require('../models/wallet');
const Supplier = require('../models/supplier');
const PurchaseOrder = require('../models/purchaseOrder');

const DRY_RUN = process.argv.includes('--dry-run');

async function migrate() {
  const connected = await connectDB();
  if (!connected) {
    console.error('Aborting: no database connection.');
    process.exitCode = 1;
    return;
  }

  const users = await User.find({ $or: [{ businessId: { $exists: false } }, { businessId: null }] });
  console.log(`Users without a business: ${users.length}`);

  let created = 0;
  const userToBusiness = new Map();

  for (const user of users) {
    let business = await Business.findOne({ ownerId: user._id });
    if (!business) {
      console.log(`${DRY_RUN ? '[dry-run] ' : ''}create business for ${user.email}`);
      if (!DRY_RUN) {
        business = await Business.create({
          name: user.businessName || `${user.name || 'My'} Business`,
          ownerId: user._id,
          email: user.email,
          phone: user.phone,
          currency: user.currency || 'KES',
          timezone: user.timezone || 'Africa/Nairobi',
        });
        await User.updateOne({ _id: user._id }, { $set: { businessId: business._id } });
      }
      created += 1;
    } else if (!DRY_RUN) {
      await User.updateOne({ _id: user._id }, { $set: { businessId: business._id } });
    }
    if (business) userToBusiness.set(String(user._id), business._id);
  }

  // Backfill documents owned by a user whose business is now known.
  const models = [
    ['Product', Product],
    ['Order', Order],
    ['Customer', Customer],
    ['Expense', Expense],
    ['Transaction', Transaction],
    ['Invoice', Invoice],
    ['TeamMember', TeamMember],
    ['Location', Location],
    ['Service', Service],
    ['Wallet', Wallet],
    ['Supplier', Supplier],
    ['PurchaseOrder', PurchaseOrder],
  ];

  for (const [label, Model] of models) {
    let backfilled = 0;
    for (const [userId, businessId] of userToBusiness.entries()) {
      const filter = { userId, $or: [{ businessId: { $exists: false } }, { businessId: null }] };
      // Customer documents link to their referrer via invitedBy, not userId.
      if (label === 'Customer') {
        Object.assign(filter, { invitedBy: userId });
        delete filter.userId;
      }
      const result = DRY_RUN
        ? await Model.countDocuments(filter)
        : (await Model.updateMany(filter, { $set: { businessId } })).modifiedCount;
      backfilled += result || 0;
    }
    console.log(`${label}: ${backfilled} document(s) ${DRY_RUN ? 'would be ' : ''}backfilled`);
  }

  console.log(`Businesses created: ${created}`);
  console.log(DRY_RUN ? 'Dry run complete — no changes written.' : 'Migration complete.');
}

migrate()
  .catch((error) => {
    console.error('Migration failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.connection.close();
  });
