const { spawn } = require('child_process');
const dotenv = require('dotenv');
const http = require('http');

dotenv.config();

const connectDB = require('./config/db');
const { initializeSocket } = require('./config/socket');
const { emailService } = require('./config/email');
const { createApp } = require('./app');

const port = process.env.PORT || 5000;
const CALLBACK_PATH = process.env.CALLBACK_PATH || '/api/mpesa/callback';

const allowedOrigins = [
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:5175',
  'https://ominbiz-business-solution.netlify.app',
  'https://omnibiz.onrender.com',
  process.env.CLIENT_URL,
  process.env.FRONTEND_URL,
].filter(Boolean);

if (!process.env.CALLBACK_URL) {
  const host = process.env.HOST || `http://localhost:${port}`;
  process.env.CALLBACK_URL = `${host}${CALLBACK_PATH}`;
}

const app = createApp();
const server = http.createServer(app);

connectDB();
emailService.init();

console.log('\n🌐 Configured CORS Origins:');
allowedOrigins.forEach((origin) => console.log(`  ✓ ${origin}`));
console.log('');

// Memory monitoring
const memoryTimer = setInterval(() => {
  const mem = process.memoryUsage();
  const usage = {
    rss: Math.round(mem.rss / 1024 / 1024) + 'MB',
    heapTotal: Math.round(mem.heapTotal / 1024 / 1024) + 'MB',
    heapUsed: Math.round(mem.heapUsed / 1024 / 1024) + 'MB',
    external: Math.round(mem.external / 1024 / 1024) + 'MB',
  };
  console.log(`Memory usage: RSS: ${usage.rss}, Heap: ${usage.heapUsed}/${usage.heapTotal}, External: ${usage.external}`);
  if (mem.heapUsed > 500 * 1024 * 1024) {
    console.warn('High memory usage detected:', usage);
  }
}, 5 * 60 * 1000);

// Socket.IO
initializeSocket(server);

// Ngrok + Server Startup
const startServer = async () => {
  if (process.env.NODE_ENV !== 'production' && process.env.NGROK_ENABLED === 'true') {
    try {
      console.log('Attempting to initialize Ngrok tunnel...');

      const ngrokProcess = spawn('ngrok', ['http', port]);

      ngrokProcess.stdout.on('data', (data) => {
        const output = data.toString();
        const match = output.match(/https:\/\/[a-z0-9-]+\.ngrok\.io/);
        if (match) {
          const ngrokUrl = match[0];
          const publicCallbackUrl = `${ngrokUrl}${CALLBACK_PATH}`;
          process.env.CALLBACK_URL = publicCallbackUrl;

          console.log('----------------------------------------------------');
          console.log(`Ngrok tunnel established at: ${ngrokUrl}`);
          console.log(`M-PESA CALLBACK URL: ${publicCallbackUrl}`);
          console.log('----------------------------------------------------');
        }
      });

      ngrokProcess.stderr.on('data', (err) => {
        console.warn('Ngrok stderr:', err.toString());
      });

      ngrokProcess.on('exit', (code) => {
        if (!process.env.CALLBACK_URL.startsWith('https://')) {
          console.warn(`Ngrok exited with code ${code}. No valid tunnel detected.`);
          if (process.env.NGROK_URL) {
            const fallbackUrl = `${process.env.NGROK_URL}${CALLBACK_PATH}`;
            process.env.CALLBACK_URL = fallbackUrl;
            console.log('----------------------------------------------------');
            console.log(`Using fallback Ngrok URL from .env: ${fallbackUrl}`);
            console.log('----------------------------------------------------');
          } else {
            console.warn('No fallback NGROK_URL set. CALLBACK_URL may be invalid for M-Pesa.');
          }
        }
      });
    } catch (error) {
      console.error('Ngrok startup error:', error.message);
    }
  }

  server.listen(port, () => {
    console.log(`MyBiz Pro Server running on port ${port}`);
    console.log(`API available at http://localhost:${port}`);
    console.log(`Socket.IO enabled for real-time notifications`);
    const mem = process.memoryUsage();
    console.log(`Initial memory usage: ${Math.round(mem.heapUsed / 1024 / 1024)}MB`);
  });
};

// Graceful shutdown: stop accepting connections, close sockets, release Mongo.
let shuttingDown = false;
const shutdown = async (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n${signal} received — shutting down MyBiz gracefully...`);
  clearInterval(memoryTimer);

  const forceExit = setTimeout(() => {
    console.error('Shutdown timed out after 10s, forcing exit.');
    process.exit(1);
  }, 10000);
  forceExit.unref();

  try {
    const { getIO } = require('./config/socket');
    try {
      getIO().close();
    } catch (socketError) {
      // Socket server was never initialised; nothing to close.
    }

    await new Promise((resolve) => server.close(resolve));

    const mongoose = require('mongoose');
    await mongoose.connection.close(false);

    clearTimeout(forceExit);
    console.log('Shutdown complete.');
    process.exit(0);
  } catch (error) {
    console.error('Error during shutdown:', error.message);
    process.exit(1);
  }
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

startServer();
