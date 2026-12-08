const express = require('express');
const router = express.Router();
const Order = require('../models/order');
const Appointment = require('../models/appointment');
const User = require('../models/user');
const Business = require('../models/business');
const Product = require('../models/product');
const Service = require('../models/service');
const Location = require('../models/location');
const TeamMember = require('../models/team');
const { notificationHelpers, getIO } = require('../config/socket');
const { emailService } = require('../config/email');
const { notificationService } = require('../services/notificationService');
const { getStorefrontDiscounts } = require('../controllers/discountController');
const { optionalAuth } = require('../middlewares/authMiddleware');
const { optionalCustomerAuth } = require('../middlewares/customerAuthMiddleware');
const { priceOrderItems, computeTotals } = require('../services/orderPricing');
const {
  normalizeCustomer,
  normalizeDelivery,
  generateOrderId,
} = require('../services/orderUtils');
const { ensureBusinessForUser } = require('../services/tenancy');
const { createNotification } = require('../services/notifications');
const orderPaymentController = require('../controllers/orderPaymentController');

// Helper: find store owner by inviteCode
async function findOwnerByInviteCode(inviteCode) {
  if (!inviteCode) return null;
  const owner = await User.findOne({ inviteCode }).select(
    '_id name email assignedAdmin role businessName inviteCode'
  );
  return owner || null;
}

// GET /api/public/storefront - Resolve a tenant storefront by subdomain.
// Works both when the API itself is addressed on the tenant host (req.tenant)
// and when the SPA calls the platform API with ?subdomain=.
router.get('/storefront', async (req, res) => {
  try {
    let business = req.tenant || null;
    const subdomain = String(req.query.subdomain || '').trim().toLowerCase();

    if (!business && subdomain) {
      business = await Business.findOne({ subdomain });
    }
    if (!business) {
      return res.status(404).json({ message: 'Store not found' });
    }
    if (business.status === 'suspended') {
      return res.status(403).json({ message: 'This store is currently unavailable' });
    }

    const owner = business.ownerId
      ? await User.findById(business.ownerId).select(
          '_id name email businessName businessEmail businessPhone businessAddress inviteCode'
        )
      : await User.findOne({ businessId: business._id }).select(
          '_id name email businessName businessEmail businessPhone businessAddress inviteCode'
        );

    if (!owner) {
      return res.status(404).json({ message: 'Store not found' });
    }

    res.json({
      store: {
        name: owner.businessName || business.name || owner.name,
        inviteCode: owner.inviteCode,
        subdomain: business.subdomain,
        url: business.subdomain
          ? `${process.env.PLATFORM_PROTOCOL || 'https'}://${business.subdomain}.${process.env.PLATFORM_ROOT_DOMAIN || 'mybiz.com'}`
          : null,
        businessEmail: owner.businessEmail || owner.email,
        businessPhone: owner.businessPhone,
        businessAddress: owner.businessAddress,
        currency: business.currency,
        taxRate: business.taxRate,
      },
    });
  } catch (error) {
    console.error('Tenant storefront resolution error:', error);
    res.status(500).json({ message: 'Failed to resolve storefront' });
  }
});

// GET /api/public/store-owner/:inviteCode - Get store owner information
router.get('/store-owner/:inviteCode', async (req, res) => {
  try {
    const { inviteCode } = req.params;
    
    const owner = await User.findOne({ inviteCode }).select('name email businessName businessEmail businessPhone businessAddress');
    
    if (!owner) {
      return res.status(404).json({ message: 'Store not found' });
    }
    
    res.json({
      name: owner.name,
      businessName: owner.businessName || owner.name,
      businessEmail: owner.businessEmail || owner.email,
      businessPhone: owner.businessPhone,
      businessAddress: owner.businessAddress
    });
  } catch (error) {
    console.error('Store owner fetch error:', error);
    res.status(500).json({ message: 'Failed to fetch store information' });
  }
});

// GET /api/public/services - Get services/appointments available
router.get('/services', async (req, res) => {
  try {
    const { inviteCode } = req.query;
    
    if (inviteCode) {
      const owner = await findOwnerByInviteCode(inviteCode);
      if (!owner) {
        return res.status(400).json({ message: 'Invalid inviteCode' });
      }
      
      // Get services from Service model (real-time synced data)
      const services = await Service.find({ 
        userId: owner._id, 
        isActive: true 
      })
        .populate('availableTeamMembers', 'fullName role')
        .populate('locations', 'name city address')
        .select('name description price duration category bookings rating image isActive')
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(); // Use lean for better performance
      
      console.log(`✅ [PUBLIC] Loaded ${services.length} services for store: ${owner.email}`);
      return res.json(services);
    }
    
    res.json([]);
  } catch (error) {
    console.error('❌ Services fetch error:', error.message);
    console.error('Error stack:', error.stack);
    res.status(500).json({ 
      message: 'Failed to fetch services',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// GET /api/public/products - Get public products for storefront
router.get('/products', async (req, res) => {
  try {
    const { inviteCode } = req.query;
    
    // ALWAYS require inviteCode for security
    if (!inviteCode) {
      return res.status(400).json({ message: 'inviteCode is required' });
    }
    
    // Get products for the specific store owner only
    const owner = await findOwnerByInviteCode(inviteCode);
    if (!owner) {
      return res.status(400).json({ message: 'Invalid inviteCode or store not found' });
    }
    
    const products = await Product.find({ userId: owner._id })
      .select('name description price category stockQuantity stock image rating isActive')
      .sort({ createdAt: -1 });
    
    console.log(`✅ [PUBLIC] Loaded ${products.length} products for store: ${owner.email}`);
    res.json(products);
  } catch (error) {
    console.error('Public products error:', error);
    res.status(500).json({ message: error.message || 'Failed to fetch products' });
  }
});

// GET /api/public/catalog - Products for the signed-in customer's store
router.get('/catalog', optionalCustomerAuth, async (req, res) => {
  try {
    const { inviteCode } = req.query;
    let owner = null;

    if (inviteCode) {
      owner = await findOwnerByInviteCode(inviteCode);
    } else if (req.customer?.businessId) {
      owner = await User.findOne({ businessId: req.customer.businessId }).select(
        '_id name email businessName inviteCode'
      );
    }

    if (!owner) {
      return res.status(404).json({ message: 'No store is linked to this account' });
    }

    const products = await Product.find({ userId: owner._id, isActive: { $ne: false } })
      .select('name description price category stockQuantity stock image rating isActive')
      .sort({ createdAt: -1 });

    res.json({
      store: {
        name: owner.businessName || owner.name,
        inviteCode: owner.inviteCode,
      },
      products,
    });
  } catch (error) {
    console.error('Public catalog error:', error);
    res.status(500).json({ message: error.message || 'Failed to fetch catalog' });
  }
});

// POST /api/public/orders - Guest order creation (storefront)
router.post('/orders', async (req, res) => {
  try {
    const {
      inviteCode,
      customer,
      items,
      deliveryInfo,
      orderType = 'standard',
      priority = 'medium',
      attachments = [],
      paymentMethod,
      notes,
    } = req.body;

    const owner = await findOwnerByInviteCode(inviteCode);
    if (!owner) {
      return res.status(400).json({ message: 'Invalid or missing inviteCode' });
    }

    const business = await ensureBusinessForUser(owner);

    // Re-price every line from the catalogue; the browser's totals are ignored.
    const priced = await priceOrderItems(items, owner._id, { profile: 'storefront', businessId: business._id });
    const normalizedDelivery = normalizeDelivery(deliveryInfo);
    const totals = computeTotals(priced.subtotal, {
      profile: 'storefront',
      deliveryMethod: normalizedDelivery.method,
    });
    const orderId = await generateOrderId();
    const approvalRequired =
      totals.total > 10000 ||
      orderType === 'bulk' ||
      orderType === 'custom' ||
      priority === 'urgent';

    const order = new Order({
      userId: owner._id, // attribute order to store owner
      businessId: business._id,
      orderId,
      customer: normalizeCustomer(customer),
      items: priced.items,
      deliveryInfo: normalizedDelivery,
      orderType,
      priority,
      subtotal: totals.subtotal,
      taxAmount: totals.taxAmount,
      shippingCost: totals.shippingCost,
      total: totals.total,
      approvalRequired,
      status: 'Submitted',
      paymentStatus: 'Pending',
      paymentMethod: typeof paymentMethod === 'string' ? paymentMethod : paymentMethod?.method,
      notes,
      attachments,
    });

    // auto-assign to admin if owner has one
    if (owner.assignedAdmin) {
      order.assignedAdmin = owner.assignedAdmin;
      order.assignedAt = new Date();
    }

    await order.save();

    // Real-time notify admins
    notificationHelpers.notifyNewOrder({
      orderId: order._id,
      orderNumber: order.orderId,
      clientName: order.customer?.name,
      total: order.total,
      status: order.status,
      requiresApproval: approvalRequired,
      priority: order.priority,
      orderType: order.orderType
    });

    await createNotification({
      userId: owner._id,
      businessId: business._id,
      type: 'order',
      category: 'Orders',
      title: `New order ${order.orderId}`,
      message: `${order.customer?.name || 'A customer'} placed an order for KES ${Number(
        order.total
      ).toLocaleString()}.`,
      link: '/dashboard/ecommerce',
      data: { orderId: String(order._id), orderNumber: order.orderId },
    });

    // Confirm the order in the signed-in customer's storefront bell.
    if (customer?.email) {
      try {
        const Customer = require('../models/customer');
        const orderingCustomer = await Customer.findOne({
          email: customer.email,
          invitedBy: owner._id,
        }).select('_id');

        if (orderingCustomer) {
          await createNotification({
            userId: orderingCustomer._id,
            businessId: business._id,
            type: 'order',
            category: 'Orders',
            title: `Order ${order.orderId} received`,
            message: `We received your order for KES ${Number(order.total).toLocaleString()}.`,
            data: { orderId: String(order._id), orderNumber: order.orderId, status: order.status },
          });
        }
      } catch (customerNotificationError) {
        console.error('Could not notify customer about their order:', customerNotificationError.message);
      }
    }

    // The store owner is usually a `client` role, which is not in the admins
    // room, so push the new-order event to their personal room as well.
    try {
      getIO().to(`user_${owner._id}`).emit('new_order', {
        type: 'new_order',
        data: {
          orderId: order._id,
          orderNumber: order.orderId,
          clientName: order.customer?.name,
          total: order.total,
          status: order.status,
          priority: order.priority,
          orderType: order.orderType,
        },
        timestamp: new Date(),
      });
    } catch (socketError) {
      // Socket server may be unavailable; the persisted notification remains.
    }

    // Email confirmations (best-effort)
    if (customer?.email) {
      emailService.sendTemplateEmail('orderCreated', customer.email, { primary: order, user: { name: customer.name } });
    }
    emailService.sendTemplateEmail('newOrderNotification', owner.email, { primary: order, user: owner });

    return res.status(201).json({ message: 'Order created successfully', order });
  } catch (error) {
    console.error('Public order error:', error);
    return res.status(400).json({ message: error.message || 'Failed to create order' });
  }
});

// POST /api/public/appointments - Guest appointment booking (storefront)
router.post('/appointments', async (req, res) => {
  try {
    const { inviteCode, customerName, customerEmail, customerPhone, service, serviceId, time, durationMinutes, notes, price } = req.body;
    
    // Validate required fields
    if (!customerName || !service || !time) {
      return res.status(400).json({ message: 'Customer name, service, and time are required' });
    }

    // Find owner by inviteCode (optional - if not provided, we'll create appointment without specific owner)
    let owner = null;
    if (inviteCode) {
      owner = await findOwnerByInviteCode(inviteCode);
    }
    
    // If no owner found but we have an inviteCode, try to find any admin user as fallback
    if (!owner && inviteCode) {
      console.log(`⚠️ No owner found for inviteCode: ${inviteCode}, using fallback`);
    }

    // If serviceId is provided, increment the booking count on the service
    if (serviceId) {
      try {
        await Service.findByIdAndUpdate(serviceId, {
          $inc: { bookings: 1 }
        });
        console.log(`✅ Incremented booking count for service: ${serviceId}`);
      } catch (serviceError) {
        console.error('Error updating service bookings:', serviceError);
      }
    }

    const appointment = new Appointment({
      userId: owner?._id || null, // Optional owner
      customerName,
      customerEmail,
      customerPhone,
      service,
      serviceId: serviceId || null,
      time,
      durationMinutes: durationMinutes || 30,
      status: 'Pending',
      notes: notes || '',
      price: price || 0
    });

    await appointment.save();

    // Emit Socket.IO event for real-time update
    try {
      const io = getIO();
      
      if (owner) {
        io.to(`user_${owner._id}`).emit('appointment_created', {
          appointment,
          userId: owner._id,
          timestamp: new Date()
        });
      }
      
      // Notify all admins
      io.to('admins').emit('appointment_created', {
        appointment,
        userId: owner?._id || null,
        timestamp: new Date()
      });
    } catch (socketError) {
      console.error('Socket.IO emission error:', socketError);
    }

    // Persist the booking notification for the store owner (shows in the
    // dashboard bell and survives a page reload).
    if (owner) {
      await createNotification({
        userId: owner._id,
        type: 'info',
        category: 'Appointments',
        title: `New booking: ${service}`,
        message: `${customerName} booked ${service} for ${new Date(time).toLocaleString()}.`,
        link: '/dashboard/appointments',
        data: {
          appointmentId: String(appointment._id),
          customerName,
          service,
          time
        }
      });
    }

    // Confirm the booking in the signed-in customer's storefront bell.
    if (owner && customerEmail) {
      try {
        const Customer = require('../models/customer');
        const bookingCustomer = await Customer.findOne({
          email: customerEmail,
          invitedBy: owner._id,
        }).select('_id');

        if (bookingCustomer) {
          await createNotification({
            userId: bookingCustomer._id,
            type: 'appointment',
            category: 'Appointments',
            title: `Booking received: ${service}`,
            message: `${service} on ${new Date(time).toLocaleString()}.`,
            data: {
              appointmentId: String(appointment._id),
              service,
              time,
              status: appointment.status,
            },
          });
        }
      } catch (customerNotificationError) {
        console.error('Could not notify customer about their booking:', customerNotificationError.message);
      }
    }

    // Send notifications
    try {
      // Email to customer
      if (customerEmail) {
        await notificationService.sendEmail({
          to: customerEmail,
          subject: 'Appointment Request Received - MyBiz',
          html: `
            <h2>Appointment Request Received</h2>
            <p>Hi ${customerName},</p>
            <p>Thank you for booking an appointment with us!</p>
            <p><strong>Service:</strong> ${service}</p>
            <p><strong>Date & Time:</strong> ${new Date(time).toLocaleString()}</p>
            <p><strong>Duration:</strong> ${durationMinutes || 30} minutes</p>
            ${price ? `<p><strong>Price:</strong> $${price}</p>` : ''}
            <p>We will confirm your appointment shortly.</p>
            <p>Best regards,<br>${owner.businessName || owner.name}</p>
          `
        });
      }

      // SMS to customer (if phone provided and SMS enabled)
      if (customerPhone) {
        await notificationService.sendSMS({
          to: customerPhone,
          message: `Appointment request received for ${service} on ${new Date(time).toLocaleDateString()} at ${new Date(time).toLocaleTimeString()}. We'll confirm shortly. - ${owner.businessName || owner.name}`
        });
      }

      // Notify owner
      await notificationService.sendCustomNotification({
        user: owner,
        title: 'New Appointment Request',
        message: `${customerName} requested ${service} on ${new Date(time).toLocaleString()}. Duration: ${durationMinutes || 30} minutes.`,
        includeEmail: true,
        includeSMS: false
      });
    } catch (notifError) {
      console.error('Notification error:', notifError);
    }

    return res.status(201).json({ 
      message: 'Appointment request submitted successfully! We will confirm shortly.',
      appointment 
    });
  } catch (error) {
    console.error('Public appointment error:', error);
    return res.status(400).json({ message: error.message || 'Failed to create appointment' });
  }
});

// GET /api/public/locations - Public branch information for a storefront
router.get('/locations', async (req, res) => {
  try {
    const { inviteCode } = req.query;
    if (!inviteCode) return res.status(400).json({ message: 'inviteCode is required' });

    const owner = await findOwnerByInviteCode(inviteCode);
    if (!owner) return res.status(400).json({ message: 'Invalid inviteCode or store not found' });

    const locations = await Location.find({ userId: owner._id })
      .select('name address city state zipCode phone email manager operatingHours status description coordinates')
      .sort({ createdAt: -1 });

    res.json(locations);
  } catch (error) {
    console.error('Public locations error:', error);
    res.status(500).json({ message: 'Failed to fetch locations' });
  }
});

// GET /api/public/team - Public team roster (no salary or private contact details)
router.get('/team', async (req, res) => {
  try {
    const { inviteCode } = req.query;
    if (!inviteCode) return res.status(400).json({ message: 'inviteCode is required' });

    const owner = await findOwnerByInviteCode(inviteCode);
    if (!owner) return res.status(400).json({ message: 'Invalid inviteCode or store not found' });

    const team = await TeamMember.find({ userId: owner._id, status: 'Active' })
      .select('fullName role profilePhoto skills availability assignedLocation')
      .populate('assignedLocation', 'name city');

    res.json(team);
  } catch (error) {
    console.error('Public team error:', error);
    res.status(500).json({ message: 'Failed to fetch team' });
  }
});

// GET /api/public/discounts - Get active storefront discounts
router.get('/discounts', getStorefrontDiscounts);

// Order payments (guest storefront + authenticated dashboard use the same handlers)
router.get('/orders/:orderId/payment-status', optionalAuth, orderPaymentController.getPaymentStatus);
router.post('/orders/:orderId/pay/mpesa', optionalAuth, orderPaymentController.initiateMpesaPayment);
router.post('/orders/:orderId/pay/cash', optionalAuth, orderPaymentController.selectCashOnDelivery);
router.post('/orders/:orderId/pay/paypal/create', optionalAuth, orderPaymentController.createPayPalPayment);
router.post('/orders/:orderId/pay/paypal/capture', optionalAuth, orderPaymentController.capturePayPalPayment);

module.exports = router;


