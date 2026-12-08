const axios = require('axios');

/**
 * Provider adapters for checkout payments.
 *
 * Credentials come only from the environment. When a provider is not
 * configured we fail fast with an actionable 503 instead of pretending the
 * payment succeeded. Amounts handed to the providers are always taken from the
 * persisted order, never from the browser.
 */

const MPESA_KEYS = [
  'MPESA_CONSUMER_KEY (or SAFARICOM_CONSUMER_KEY)',
  'MPESA_CONSUMER_SECRET (or SAFARICOM_CONSUMER_SECRET)',
  'MPESA_SHORTCODE (or MPESA_BUSINESS_SHORTCODE / BUSINESS_SHORT_CODE)',
  'MPESA_PASSKEY (or SAFARICOM_PASSKEY)',
  'MPESA_CALLBACK_URL (or CALLBACK_URL)',
];

function providerError(message, status = 502) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function mpesaConfig() {
  return {
    consumerKey: process.env.MPESA_CONSUMER_KEY || process.env.SAFARICOM_CONSUMER_KEY,
    consumerSecret: process.env.MPESA_CONSUMER_SECRET || process.env.SAFARICOM_CONSUMER_SECRET,
    shortCode:
      process.env.MPESA_BUSINESS_SHORTCODE ||
      process.env.MPESA_SHORTCODE ||
      process.env.BUSINESS_SHORT_CODE,
    passkey: process.env.MPESA_PASSKEY || process.env.SAFARICOM_PASSKEY,
    environment: (process.env.MPESA_ENVIRONMENT || 'sandbox').toLowerCase(),
    callbackUrl: process.env.MPESA_CALLBACK_URL || process.env.CALLBACK_URL,
    baseUrl:
      (process.env.MPESA_ENVIRONMENT || 'sandbox').toLowerCase() === 'production'
        ? 'https://api.safaricom.co.ke'
        : process.env.SAFARICOM_BASE_URL || 'https://sandbox.safaricom.co.ke',
  };
}

function isMpesaConfigured(config = mpesaConfig()) {
  return Boolean(
    config.consumerKey &&
      config.consumerSecret &&
      config.shortCode &&
      config.passkey &&
      config.callbackUrl
  );
}

function mpesaMissingKeys(config = mpesaConfig()) {
  const missing = [];
  if (!config.consumerKey) missing.push(MPESA_KEYS[0]);
  if (!config.consumerSecret) missing.push(MPESA_KEYS[1]);
  if (!config.shortCode) missing.push(MPESA_KEYS[2]);
  if (!config.passkey) missing.push(MPESA_KEYS[3]);
  if (!config.callbackUrl) missing.push(MPESA_KEYS[4]);
  return missing;
}

function normalizePhone(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('0')) digits = `254${digits.slice(1)}`;
  else if (digits.startsWith('7') && digits.length === 9) digits = `254${digits}`;
  else if (digits.startsWith('254') && digits.length === 12) return digits;
  else if (digits.length === 10 && digits.startsWith('254')) return digits;
  return digits.startsWith('254') ? digits : `254${digits.slice(-9)}`;
}

function isValidKenyanPhone(phone) {
  return /^254[17]\d{8}$/.test(normalizePhone(phone));
}

async function getMpesaAccessToken(config) {
  const auth = Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString('base64');
  const url = `${config.baseUrl.replace(/\/$/, '')}/oauth/v1/generate?grant_type=client_credentials`;

  try {
    const response = await axios.get(url, {
      headers: { Authorization: `Basic ${auth}` },
      timeout: 15000,
    });

    if (!response.data?.access_token) {
      throw new Error('Safaricom did not return an access token');
    }
    return response.data.access_token;
  } catch (error) {
    const detail = error.response?.data?.errorMessage || error.message;
    throw providerError(`Could not authenticate with M-Pesa: ${detail}`);
  }
}

function mpesaTimestamp() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(
    now.getHours()
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

async function initiateMpesaStkPush({ phone, amount, accountReference, description }) {
  const config = mpesaConfig();
  if (!isMpesaConfigured(config)) {
    throw providerError(
      `M-Pesa is not configured on the server. Missing: ${mpesaMissingKeys(config).join(', ')}`,
      503
    );
  }

  const normalizedPhone = normalizePhone(phone);
  if (!isValidKenyanPhone(normalizedPhone)) {
    throw providerError('Enter a valid Safaricom phone number, e.g. 0712345678', 400);
  }

  const numericAmount = Math.round(Number(amount));
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    throw providerError('Payment amount must be greater than zero', 400);
  }

  const accessToken = await getMpesaAccessToken(config);
  const timestamp = mpesaTimestamp();
  const password = Buffer.from(
    `${config.shortCode}${config.passkey}${timestamp}`
  ).toString('base64');

  const payload = {
    BusinessShortCode: config.shortCode,
    Password: password,
    Timestamp: timestamp,
    TransactionType: 'CustomerPayBillOnline',
    Amount: numericAmount,
    PartyA: normalizedPhone,
    PartyB: config.shortCode,
    PhoneNumber: normalizedPhone,
    CallBackURL: config.callbackUrl,
    AccountReference: String(accountReference).slice(0, 12),
    TransactionDesc: String(description || 'Order payment').slice(0, 60),
  };

  let response;
  try {
    response = await axios.post(
      `${config.baseUrl.replace(/\/$/, '')}/mpesa/stkpush/v1/processrequest`,
      payload,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        timeout: 20000,
      }
    );
  } catch (error) {
    const detail =
      error.response?.data?.errorMessage ||
      error.response?.data?.ResponseDescription ||
      error.message;
    throw providerError(`M-Pesa rejected the payment request: ${detail}`);
  }

  if (String(response.data?.ResponseCode) !== '0' || !response.data?.CheckoutRequestID) {
    throw providerError(
      response.data?.ResponseDescription || 'M-Pesa did not accept the payment request'
    );
  }

  return {
    checkoutRequestId: response.data.CheckoutRequestID,
    merchantRequestId: response.data.MerchantRequestID,
    customerMessage: response.data.CustomerMessage,
    phone: normalizedPhone,
    amount: numericAmount,
    raw: response.data,
  };
}

async function queryMpesaStatus(checkoutRequestId) {
  const config = mpesaConfig();
  if (!isMpesaConfigured(config)) {
    throw providerError('M-Pesa is not configured on the server', 503);
  }

  const accessToken = await getMpesaAccessToken(config);
  const timestamp = mpesaTimestamp();
  const password = Buffer.from(
    `${config.shortCode}${config.passkey}${timestamp}`
  ).toString('base64');

  const response = await axios.post(
    `${config.baseUrl.replace(/\/$/, '')}/mpesa/stkpushquery/v1/query`,
    {
      BusinessShortCode: config.shortCode,
      Password: password,
      Timestamp: timestamp,
      CheckoutRequestID: checkoutRequestId,
    },
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      timeout: 15000,
    }
  );

  return response.data;
}

function paypalConfig() {
  return {
    clientId: process.env.PAYPAL_CLIENT_ID,
    clientSecret: process.env.PAYPAL_CLIENT_SECRET,
    environment: (process.env.PAYPAL_ENVIRONMENT || 'sandbox').toLowerCase(),
    currency: (process.env.PAYPAL_CURRENCY || 'USD').toUpperCase(),
    kesPerUnit: Number(process.env.PAYPAL_KES_PER_USD) || 130,
    baseUrl:
      (process.env.PAYPAL_ENVIRONMENT || 'sandbox').toLowerCase() === 'live'
        ? 'https://api.paypal.com'
        : 'https://api.sandbox.paypal.com',
  };
}

function isPayPalConfigured(config = paypalConfig()) {
  return Boolean(config.clientId && config.clientSecret);
}

async function getPayPalAccessToken(config) {
  const auth = Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64');

  try {
    const response = await axios.post(
      `${config.baseUrl}/v1/oauth2/token`,
      'grant_type=client_credentials',
      {
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        timeout: 15000,
      }
    );
    return response.data.access_token;
  } catch (error) {
    const detail = error.response?.data?.error_description || error.message;
    throw providerError(`Could not authenticate with PayPal: ${detail}`);
  }
}

async function createPayPalOrder({ order }) {
  const config = paypalConfig();
  if (!isPayPalConfigured(config)) {
    throw providerError(
      'PayPal is not configured on the server. Missing: PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET',
      503
    );
  }

  const orderTotalKes = Number(order.total) || 0;
  const amount =
    config.currency === 'KES'
      ? Math.round(orderTotalKes * 100) / 100
      : Math.round((orderTotalKes / config.kesPerUnit) * 100) / 100;

  if (!(amount > 0)) {
    throw providerError('PayPal amount must be greater than zero', 400);
  }

  const accessToken = await getPayPalAccessToken(config);

  let response;
  try {
    response = await axios.post(
      `${config.baseUrl}/v2/checkout/orders`,
      {
        intent: 'CAPTURE',
        purchase_units: [
          {
            custom_id: String(order._id),
            description: `Order ${order.orderId}`.slice(0, 127),
            amount: { currency_code: config.currency, value: amount.toFixed(2) },
          },
        ],
      },
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        timeout: 20000,
      }
    );
  } catch (error) {
    const detail =
      error.response?.data?.details?.[0]?.description ||
      error.response?.data?.message ||
      error.message;
    throw providerError(`PayPal could not create the order: ${detail}`);
  }

  return {
    paypalOrderId: response.data.id,
    amount,
    currency: config.currency,
    raw: response.data,
  };
}

async function capturePayPalOrder(paypalOrderId) {
  const config = paypalConfig();
  if (!isPayPalConfigured(config)) {
    throw providerError('PayPal is not configured on the server', 503);
  }

  const accessToken = await getPayPalAccessToken(config);

  let response;
  try {
    response = await axios.post(
      `${config.baseUrl}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`,
      {},
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        timeout: 20000,
      }
    );
  } catch (error) {
    const detail =
      error.response?.data?.details?.[0]?.description ||
      error.response?.data?.message ||
      error.message;
    throw providerError(`PayPal could not capture the payment: ${detail}`);
  }

  const capture =
    response.data?.purchase_units?.[0]?.payments?.captures?.[0] || null;

  return {
    status: response.data?.status,
    captureId: capture?.id,
    amount: capture ? Number(capture.amount?.value) : undefined,
    currency: capture?.amount?.currency_code,
    raw: response.data,
  };
}

module.exports = {
  mpesaConfig,
  isMpesaConfigured,
  mpesaMissingKeys,
  normalizePhone,
  isValidKenyanPhone,
  initiateMpesaStkPush,
  queryMpesaStatus,
  paypalConfig,
  isPayPalConfigured,
  createPayPalOrder,
  capturePayPalOrder,
};
