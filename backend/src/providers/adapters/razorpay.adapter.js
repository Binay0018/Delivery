import crypto from 'node:crypto';

function requireKeys() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  const missing = [];
  if (!keyId) missing.push('RAZORPAY_KEY_ID');
  if (!keySecret) missing.push('RAZORPAY_KEY_SECRET');
  if (missing.length) {
    const err = new Error(Missing Razorpay credentials: );
    err.code = 'RAZORPAY_CONFIG_MISSING';
    throw err;
  }
  return { keyId, keySecret };
}

export function createOrder({ amountPaise, currency = 'INR', receipt, notes = {} }) {
  // Pure payload builder; actual HTTP call is performed by provider/service layer.
  requireKeys();
  return { amount: amountPaise, currency, receipt, notes, payment_capture: 1 };
}

export function verifyCheckoutSignature({ razorpayOrderId, razorpayPaymentId, razorpaySignature, keySecret = process.env.RAZORPAY_KEY_SECRET }) {
  if (!keySecret) throw Object.assign(new Error('Missing Razorpay credentials: RAZORPAY_KEY_SECRET'), { code: 'RAZORPAY_CONFIG_MISSING' });
  const expected = crypto.createHmac('sha256', keySecret).update(${razorpayOrderId}|).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(razorpaySignature || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function verifyWebhookSignature(rawBody, signature, keySecret = process.env.RAZORPAY_WEBHOOK_SECRET || process.env.PAYMENT_WEBHOOK_SECRET) {
  if (!keySecret) throw Object.assign(new Error('Missing Razorpay webhook secret'), { code: 'RAZORPAY_CONFIG_MISSING' });
  const expected = crypto.createHmac('sha256', keySecret).update(Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody))).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function refund({ paymentId, amountPaise, notes = {}, fetchImpl = fetch }) {
  const { keyId, keySecret } = requireKeys();
  const auth = Buffer.from(${keyId}:).toString('base64');
  const resp = await fetchImpl(https://api.razorpay.com/v1/payments//refund, {
    method: 'POST',
    headers: { Authorization: Basic , 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: amountPaise, notes }),
  });
  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const err = new Error('Razorpay refund failed');
    err.status = resp.status;
    err.payload = payload;
    throw err;
  }
  return payload;
}

export async function fetchPayment({ paymentId, fetchImpl = fetch }) {
  const { keyId, keySecret } = requireKeys();
  const auth = Buffer.from(${keyId}:).toString('base64');
  const resp = await fetchImpl(https://api.razorpay.com/v1/payments/, {
    headers: { Authorization: Basic  },
  });
  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const err = new Error('Razorpay fetch payment failed');
    err.status = resp.status;
    err.payload = payload;
    throw err;
  }
  return payload;
}