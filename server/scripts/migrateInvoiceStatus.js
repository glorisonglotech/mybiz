#!/usr/bin/env node
/**
 * Migrates legacy invoice documents to the current schema.
 *
 * Old enum:  Paid | Unpaid | Pending, with only `totalAmount` and no items.
 * New enum:  unpaid | partial | paid | void, with items/subtotal/balanceDue.
 *
 * Also prepares collections that moved from a global unique index to a
 * per-business one by dropping the legacy global indexes (the compound
 * indexes are created by Mongoose on the next application start):
 *   products.sku_1            -> (businessId, sku)
 *   purchaseorders.orderNumber_1 -> (businessId, orderNumber)
 *
 * Usage:
 *   node scripts/migrateInvoiceStatus.js --dry-run
 *   node scripts/migrateInvoiceStatus.js
 */
require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../config/db');

const Invoice = require('../models/invoice');
const Business = require('../models/business');

const DRY_RUN = process.argv.includes('--dry-run');

const STATUS_MAP = { Paid: 'paid', Unpaid: 'unpaid', Pending: 'unpaid', paid: 'paid', unpaid: 'unpaid', pending: 'unpaid' };

async function migrateInvoices() {
  const legacy = await Invoice.find({}).select('paymentStatus totalAmount amountPaid items businessId invoiceNumber').lean();
  let updated = 0;
  let skipped = 0;

  for (const invoice of legacy) {
    const updates = {};

    const mappedStatus = STATUS_MAP[invoice.paymentStatus];
    if (!mappedStatus) {
      console.warn(`skip ${invoice._id}: unknown status "${invoice.paymentStatus}"`);
      skipped += 1;
      continue;
    }
    if (mappedStatus !== invoice.paymentStatus) updates.paymentStatus = mappedStatus;

    // Legacy rows have no items: synthesize one so reports can render them.
    if (!Array.isArray(invoice.items) || invoice.items.length === 0) {
      const total = Number(invoice.totalAmount) || 0;
      updates.items = [
        {
          description: 'Legacy invoice (migrated)',
          quantity: 1,
          unitPrice: total,
          lineTotal: total,
        },
      ];
      updates.subtotal = total;
      updates.totalAmount = total;
      updates.taxAmount = 0;
      updates.taxRate = 0;
      updates.discountAmount = 0;
    }

    const amountPaid = Number(invoice.amountPaid) || 0;
    if (invoice.amountPaid === undefined) {
      // A legacy "Paid" invoice is treated as fully settled.
      updates.amountPaid = mappedStatus === 'paid' ? Number(invoice.totalAmount) || 0 : 0;
    }
    const total = Number(updates.totalAmount ?? invoice.totalAmount) || 0;
    updates.balanceDue = Math.max(total - Number(updates.amountPaid ?? amountPaid), 0);

    if (!invoice.businessId) {
      // A business id can only be derived from the owner; leave for
      // migrateTenancy.js and report it instead of writing an invalid doc.
      console.warn(`skip ${invoice._id}: missing businessId (run migrateTenancy first)`);
      skipped += 1;
      continue;
    }
    if (!invoice.invoiceNumber) {
      const number = await Business.nextInvoiceNumber(invoice.businessId);
      if (number) updates.invoiceNumber = number;
    }
    if (!updates.dueDate) updates.dueDate = new Date();

    if (Object.keys(updates).length === 0) {
      skipped += 1;
      continue;
    }

    if (!DRY_RUN) {
      await Invoice.collection.updateOne({ _id: invoice._id }, { $set: updates });
    }
    updated += 1;
  }

  console.log(`Invoices ${DRY_RUN ? 'to update' : 'updated'}: ${updated}; skipped: ${skipped}`);
}

const LEGACY_UNIQUE_INDEXES = [
  { collection: 'products', index: 'sku_1' },
  { collection: 'purchaseorders', index: 'orderNumber_1' },
];

async function dropLegacyProductIndex() {
  for (const { collection, index } of LEGACY_UNIQUE_INDEXES) {
    try {
      const indexes = await mongoose.connection.collection(collection).indexes();
      const legacy = indexes.find((entry) => entry.name === index && entry.unique);
      if (!legacy) {
        console.log(`${collection}: no legacy unique ${index} index found`);
        continue;
      }
      if (DRY_RUN) {
        console.log(`${collection}: would drop legacy unique index ${index}`);
        continue;
      }
      await mongoose.connection.collection(collection).dropIndex(index);
      console.log(`${collection}: dropped legacy unique index ${index}`);
    } catch (error) {
      console.log(`${collection}: index migration skipped —`, error.message);
    }
  }
}

async function main() {
  const connected = await connectDB();
  if (!connected) {
    console.error('Aborting: no database connection.');
    process.exitCode = 1;
    return;
  }

  await migrateInvoices();
  await dropLegacyProductIndex();
  console.log(DRY_RUN ? 'Dry run complete — no changes written.' : 'Migration complete.');
}

main()
  .catch((error) => {
    console.error('Migration failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.connection.close();
  });
