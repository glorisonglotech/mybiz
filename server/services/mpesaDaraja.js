const axios = require('axios');

/**
 * Minimal, production-oriented Safaricom Daraja client for POS payments.
 *
 * Reuses the M-Pesa credentials already configured for the platform
 * (MPESA_* with SAFARICOM_* aliases) and keeps a token until shortly before
 * it expires. A missing credential or public callback URL produces a clear
 * 503 instead of a fabricated success.
 */

let cachedToken = null;
let cachedTokenExpiresAt = 0;

function getConfig() {
  const environment = (
    process.env.MPESA_ENVIRONMENT ||
    process.env.SAFARICOM_ENVIRONMENT ||
    'sandbox'
  ).toLowerCase();

  const baseUrl = (
    process.env.MPESA_BASE_URL ||
    process.env.SAFARICOM_BASE_URL ||
    (environment === 'production'
      ? 'https://api.safaricom.co.ke'
      : 'https://sandbox.safaricom.co.ke')
  ).replace(/\/$/, '');

  return {
    consumerKey: process.env.MPESA_CONSUMER_KEY || process.env.SAFARICOM_CONSUMER_KEY,
    consumerSecret: process.env.MPESA_CONSUMER_SECRET || process.env.SAFARICOM_CONSUMER_SECRET,
    shortcode: process.env.MPESA_SHORTCODE || process.env.BUSINESS_SHORT_CODE,
    passkey: process.env.MPESA_PASSKEY || process.env.SAFARICOM_PASSKEY,
    environment,
    baseUrl,
    callbackPath: process.env.MPESA_STK_CALLBACK_PATH || '/api/pos/mpesa/callback',
    callbackUrl: process.env.MPESA_CALLBACK_URL || process.env.CALLBACK_URL,
    ngrokUrl: process.env.NGROK_URL,
  };
}

function isConfigured() {
  const config = getConfig();
  return Boolean(config.consumerKey && config.consumerSecret && config.shortcode && config.passkey);
}

function configError(message) {
  const error = new Error(message);
  error.status = 503;
  error.code = 'MPESA_NOT_CONFIGURED';
  return error;
}

/** Normalizes 07xx/7xx/+2547xx to the 2547xxxxxxxx form Daraja expects. */
function normalizePhone(msisdn) {
  let phone = String(msisdn || '').replace(/\D/g, '');
  if (!phone) return '';
  if (phone.startsWith('0')) phone = `254${phone.slice(1)}`;
  else if (phone.startsWith('7') || phone.startsWith('1')) phone = `254${phone}`;
  else if (phone.startsWith('254')) {
    // already normalized
  } else {
    phone = `254${phone.slice(-9)}`;
  }
  return phone;
}

async function getAccessToken() {
  const config = getConfig();
  if (!config.consumerKey || !config.consumerSecret) {
    throw configError('M-Pesa consumer key and secret are not configured');
  }

  if (cachedToken && Date.now() < cachedTokenExpiresAt) return cachedToken;

  const auth = Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString('base64');
  const response = await axios.get(
    `${config.baseUrl}/oauth/v1/generate?grant_type=client_credentials`,
    { headers: { Authorization: `Basic ${auth}` }, timeout: 15000 }
  );

  if (!response?.data?.access_token) {
    throw new Error('Safaricom did not return an access token');
  }

  cachedToken = response.data.access_token;
  const expiresIn = Number(response.data.expires_in) || 3599;
  cachedTokenExpiresAt = Date.now() + Math.max(expiresIn - 60, 60) * 1000;
  return cachedToken;
}

/** Nairobi timestamp (YYYYMMDDHHmmss) used to build the STK password. */
function nairobiTimestamp(date = new Date()) {
  const nairobi = new Date(date.getTime() + 3 * 60 * 60 * 1000);
  const pad = (value) => String(value).padStart(2, '0');
  return (
    `${nairobi.getUTCFullYear()}${pad(nairobi.getUTCMonth() + 1)}${pad(nairobi.getUTCDate())}` +
    `${pad(nairobi.getUTCHours())}${pad(nairobi.getUTCMinutes())}${pad(nairobi.getUTCSeconds())}`
  );
}

function resolveCallbackUrl() {
  const config = getConfig();
  let url = config.callbackUrl;

  if ((!url || !url.startsWith('https://')) && config.ngrokUrl?.startsWith('https://')) {
    url = `${config.ngrokUrl.replace(/\/$/, '')}${config.callbackPath}`;
  }

  if (!url || !url.startsWith('https://')) {
    throw configError(
      'M-Pesa needs a public HTTPS callback URL. Set MPESA_CALLBACK_URL (for example https://api.mybiz.com/api/pos/mpesa/callback).'
    );
  }
  return url;
}

/**
 * Sends an STK Push. Returns the Daraja identifiers and the customer message.
 */
async function stkPush({ phone, amount, accountReference, description }) {
  const config = getConfig();
  if (!isConfigured()) {
    throw configError('M-Pesa is not configured for this deployment');
  }

  const normalizedPhone = normalizePhone(phone);
  if (!/^254\d{9}$/.test(normalizedPhone)) {
    const error = new Error('Enter a valid Kenyan M-Pesa phone number');
    error.status = 400;
    error.code = 'INVALID_PHONE';
    throw error;
  }

  const numericAmount = Math.round(Number(amount));
  if (!Number.isFinite(numericAmount) || numericAmount < 1) {
    const error = new Error('M-Pesa amount must be at least KES 1');
    error.status = 400;
    throw error;
  }

  const timestamp = nairobiTimestamp();
  const password = Buffer.from(`${config.shortcode}${config.passkey}${timestamp}`).toString('base64');
  const callbackUrl = resolveCallbackUrl();
  const token = await getAccessToken();

  const payload = {
    BusinessShortCode: config.shortcode,
    Password: password,
    Timestamp: timestamp,
    TransactionType: 'CustomerPayBillOnline',
    Amount: numericAmount,
    PartyA: normalizedPhone,
    PartyB: config.shortcode,
    PhoneNumber: normalizedPhone,
    CallBackURL: callbackUrl,
    AccountReference: String(accountReference || 'POS').slice(0, 12),
    TransactionDesc: String(description || 'POS payment').slice(0, 100),
  };

  try {
    const response = await axios.post(
      `${config.baseUrl}/mpesa/stkpush/v1/processrequest`,
      payload,
      { headers: { Authorization: `Bearer ${token}` }, timeout: 25000 }
    );

    const data = response.data || {};
    if (data.ResponseCode && String(data.ResponseCode) !== '0') {
      const error = new Error(data.ResponseDescription || data.errorMessage || 'M-Pesa rejected the request');
      error.status = 502;
      error.code = 'MPESA_REJECTED';
      error.details = data;
      throw error;
    }

    return {
      merchantRequestId: data.MerchantRequestID,
      checkoutRequestId: data.CheckoutRequestID,
      responseCode: data.ResponseCode,
      responseDescription: data.ResponseDescription,
      customerMessage: data.CustomerMessage,
      phone: normalizedPhone,
    };
  } catch (error) {
    if (error.code === 'MPESA_REJECTED') throw error;
    const detail = error.response?.data?.errorMessage || error.response?.data?.ResponseDescription || error.message;
    const wrapped = new Error(`M-Pesa request failed: ${detail}`);
    wrapped.status = 502;
    wrapped.code = 'MPESA_REQUEST_FAILED';
    wrapped.details = error.response?.data;
    throw wrapped;
  }
}

/** Queries the final state of an STK request (used for reconciliation). */
async function queryStatus(checkoutRequestId) {
  const config = getConfig();
  if (!isConfigured()) throw configError('M-Pesa is not configured for this deployment');

  const timestamp = nairobiTimestamp();
  const password = Buffer.from(`${config.shortcode}${config.passkey}${timestamp}`).toString('base64');
  const token = await getAccessToken();

  try {
    const response = await axios.post(
      `${config.baseUrl}/mpesa/stkpushquery/v1/query`,
      {
        BusinessShortCode: config.shortcode,
        Password: password,
        Timestamp: timestamp,
        CheckoutRequestID: checkoutRequestId,
      },
      { headers: { Authorization: `Bearer ${token}` }, timeout: 25000 }
    );

    return {
      resultCode: Number(response.data?.ResultCode),
      resultDesc: response.data?.ResultDesc,
      responseCode: response.data?.ResponseCode,
      raw: response.data,
    };
  } catch (error) {
    const detail = error.response?.data;
    // Daraja returns a body with ResultCode even on a 400 for some states.
    if (detail && detail.ResultCode !== undefined) {
      return {
        resultCode: Number(detail.ResultCode),
        resultDesc: detail.ResultDesc || detail.errorMessage,
        responseCode: detail.ResponseCode,
        raw: detail,
      };
    }
    const wrapped = new Error(`M-Pesa status check failed: ${detail?.errorMessage || error.message}`);
    wrapped.status = 502;
    wrapped.code = 'MPESA_QUERY_FAILED';
    throw wrapped;
  }
}

module.exports = {
  getConfig,
  isConfigured,
  normalizePhone,
  getAccessToken,
  nairobiTimestamp,
  resolveCallbackUrl,
  stkPush,
  queryStatus,
};
