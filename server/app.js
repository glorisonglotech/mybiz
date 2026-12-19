const express = require('express');
const cors = require('cors');
const path = require('path');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { getDBStatus } = require('./config/db');
const { resolveSubdomainTenant } = require('./middlewares/tenantMiddleware');

const authRoutes = require('./routes/authRoutes');
const teamRouter = require('./routes/teamRoutes');
const productRouter = require('./routes/productRoutes');
const orderRouter = require('./routes/orderRoutes');
const invoiceRouter = require('./routes/invoiceRoutes');
const expenseRouter = require('./routes/expenseRoutes');
const appointmentRouter = require('./routes/appointmentRoutes');
const financialRouter = require('./routes/financialRoutes');
const userRouter = require('./routes/userRoutes');
const paymentRouter = require('./routes/paymentRoutes');
const locationRouter = require('./routes/locationRoutes');
const mpesaRoutes = require('./routes/mpesaRoutes');
const serviceRoutes = require('./routes/serviceRoutes');
const discountRoutes = require('./routes/discountRoutes');
const feedbackRoutes = require('./routes/feedbackRoutes');
const wishlistRoutes = require('./routes/wishlistRoutes');

/**
 * Builds the Express application without binding a port.
 *
 * Keeping the app separate from the listener lets tests exercise the real
 * middleware chain (helmet, CORS, rate limits, auth, tenant resolution) with
 * supertest, and lets `server.js` own sockets, the database and ngrok.
 */
function createApp() {
  const app = express();

  // Origins may be configured with or without a trailing slash; browsers
  // never send one in the Origin header, so normalize before comparing.
  const normalizeOrigin = (value) =>
    typeof value === 'string' ? value.trim().replace(/\/+$/, '') : value;

  const allowedOrigins = [
    'http://localhost:5173',
    'http://localhost:5174',
    'http://localhost:5175',
    'https://ominbiz-business-solution.netlify.app',
    'https://omnibiz.onrender.com',
    process.env.CLIENT_URL,
    process.env.FRONTEND_URL,
    ...(process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',') : []),
  ]
    .map(normalizeOrigin)
    .filter(Boolean);

  const isAllowedOrigin = (origin) => {
    if (allowedOrigins.indexOf(origin) !== -1) return true;
    try {
      const { hostname } = new URL(origin);
      // Tenant storefront subdomains: {store}.localhost in dev, {store}.mybiz.com in prod
      if (hostname.endsWith('.localhost') || hostname.endsWith('.127.0.0.1') || hostname.endsWith('.mybiz.com')) {
        return true;
      }
    } catch {
      return false;
    }
    return false;
  };

  const corsOptions = {
    origin: function (origin, callback) {
      if (!origin) return callback(null, true);
      if (isAllowedOrigin(origin) || process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test') {
        return callback(null, true);
      }
      console.warn(`CORS blocked origin: ${origin}`);
      return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Idempotency-Key'],
    exposedHeaders: ['Content-Range', 'X-Content-Range', 'X-Total-Count'],
    maxAge: 86400,
  };

  app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  if (process.env.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'test') {
    app.use((req, res, next) => {
      console.log(`${new Date().toISOString()} - ${req.method} ${req.originalUrl.split('?')[0]}`);
      next();
    });
  }

  app.use(express.json({ limit: '2mb' }));
  app.use(cors(corsOptions));

  // Resolve acme.mybiz.com (and future custom domains) to a tenant before any
  // route runs. Requests on the platform root continue without a tenant.
  app.use(resolveSubdomainTenant);

  const globalLimiter = rateLimit({
    windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
    limit: Number(process.env.RATE_LIMIT_MAX_REQUESTS) || 600,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { message: 'Too many requests. Please slow down and try again shortly.' },
  });

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: process.env.NODE_ENV === 'test' ? 1000 : 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { message: 'Too many authentication attempts. Try again in 15 minutes.' },
  });

  app.use('/api', globalLimiter);
  app.use('/api/auth/login', authLimiter);
  app.use('/api/auth/register', authLimiter);
  app.use('/api/auth/forgot-password', authLimiter);
  app.use('/api/customers/auth/login', authLimiter);
  app.use('/api/platform/auth/login', authLimiter);

  app.get('/', (req, res) => {
    res.json({ message: 'MyBiz API is running', version: '1.0.0' });
  });

  app.get('/api/health', (req, res) => {
    const db = getDBStatus();
    res.status(db.isConnected ? 200 : 503).json({
      status: db.isConnected ? 'ok' : 'degraded',
      uptimeSeconds: Math.floor(process.uptime()),
      database: db,
      environment: process.env.NODE_ENV || 'development',
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/mpesa', mpesaRoutes);
  app.use('/api/team', teamRouter);
  app.use('/api/products', productRouter);
  app.use('/api/inventory', productRouter);
  app.use('/api/orders', orderRouter);
  app.use('/api/invoices', invoiceRouter);
  app.use('/api/expenses', expenseRouter);
  app.use('/api/appointments', appointmentRouter);
  app.use('/api', financialRouter);
  app.use('/api/user', userRouter);
  app.use('/api/payments', paymentRouter);
  app.use('/api/locations', locationRouter);
  app.use('/api/services', serviceRoutes);
  app.use('/api/discounts', discountRoutes);
  app.use('/api/feedback', feedbackRoutes);
  app.use('/api/wishlist', wishlistRoutes);
  app.use('/api/purchasing', require('./routes/purchasingRoutes'));
  app.use('/api/admin', require('./routes/adminRoutes'));
  app.use('/api/client', require('./routes/clientRoutes'));
  app.use('/api/customer', require('./routes/customerRoutes'));
  app.use('/api/customers', require('./routes/customerRoutes'));
  app.use('/api/support', require('./routes/supportRoutes'));
  app.use('/api/sessions', require('./routes/liveSessionRoutes'));
  app.use('/api/ai', require('./routes/aiRoutes'));
  app.use('/api/security', require('./routes/securityRoutes'));
  app.use('/api/public', require('./routes/publicRoutes'));
  app.use('/api/wallet', require('./routes/walletRoutes'));
  app.use('/api/upload', require('./routes/uploadRoutes'));
  app.use('/api/activities', require('./routes/activityRoutes'));
  app.use('/api/notifications', require('./routes/notificationRoutes'));
  app.use('/api/connections', require('./routes/connectionRoutes'));
  app.use('/api/dashboard', require('./routes/dashboardRoutes'));
  app.use('/api/reports', require('./routes/reportRoutes'));
  app.use('/api/subscriptions', require('./routes/subscriptionRoutes'));
  app.use('/api/search', require('./routes/searchRoutes'));
  app.use('/api/customers/auth', require('./routes/customerAuthRoutes'));
  app.use('/api/messages', require('./routes/messageRoutes'));
  app.use('/api/tenant', require('./routes/tenantRoutes'));
  app.use('/api/pos', require('./routes/posRoutes'));
  app.use('/api/platform', require('./routes/platformRoutes'));
  app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

  app.use((req, res) => {
    res.status(404).json({ message: `Route ${req.originalUrl} not found` });
  });

  app.use((err, req, res, next) => {
    console.error('Global error handler:', err.message);
    const isDevelopment = process.env.NODE_ENV === 'development';
    res.status(err.status || 500).json({
      message: isDevelopment ? err.message || 'Internal Server Error' : 'Internal Server Error',
      ...(isDevelopment && { stack: err.stack }),
    });
  });

  return app;
}

module.exports = { createApp };
