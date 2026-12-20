import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { PAYMENT_METHOD, PAYMENT_STATUS } from '../constants/payment.js';
import { ORDER_STATUS } from '../constants/orderStatus.js';
import { ROLES } from '../constants/roles.js';
import { Order } from '../models/order.model.js';
import { Payment } from '../models/payment.model.js';
import { PaymentEvent } from '../models/paymentEvent.model.js';
import { ApiError } from '../utils/ApiError.js';
import { idOf, sameId } from '../utils/ids.js';
import { rupeesToPaise } from '../utils/money.js';

function signMock(payload, secret = env.PAYMENT_WEBHOOK_SECRET) {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function verifyMockWebhookSignature(rawBody, signature) {
  const expected = signMock(rawBody);
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function verifyRazorpayCheckoutSignature({ orderId, paymentId, signature }) {
  const secret = env.RAZORPAY_KEY_SECRET;
  const expected = crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function verifyRazorpayWebhookSignature(rawBody, signature) {
  const secret = env.RAZORPAY_WEBHOOK_SECRET;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function assertCanAccess(actor, order) {
  if (actor.role === ROLES.CUSTOMER && !sameId(order.customer, actor._id)) {
    throw ApiError.forbidden('ORDER_ACCESS_DENIED', 'You can only access payment for your own order');
  }
}

function orderAmountPaise(order) {
  return rupeesToPaise(order.pricing?.total ?? 0);
}

export async function getOrderPayment({ actor, orderId }) {
  const order = await Order.findById(orderId).select('customer payment pricing orderNumber');
  if (!order) throw ApiError.notFound('ORDER_NOT_FOUND', 'Order not found');
  assertCanAccess(actor, order);
  const payment = order.payment?.paymentId
    ? await Payment.findById(order.payment.paymentId)
    : await Payment.findOne({ order: order._id }).sort({ createdAt: -1 });
  return { order: order.toJSON(), payment: payment ? payment.toJSON() : null };
}

async function syncOrderPaymentSummary(order, payment) {
  order.payment = {
    ...(order.payment?.toObject ? order.payment.toObject() : (order.payment || {})),
    method: payment.method === 'online' ? 'online' : PAYMENT_METHOD.COD,
    status: payment.status === 'paid' ? PAYMENT_STATUS.PAID
      : payment.status === 'refunded' ? PAYMENT_STATUS.REFUNDED
<<<<<<< HEAD
      : payment.status === 'partially_refunded' ? PAYMENT_STATUS.PARTIALLY_REFUNDED
=======
      : payment.status === 'partially_refunded' ? PAYMENT_STATUS.REFUNDED
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
      : payment.status === 'failed' ? PAYMENT_STATUS.FAILED
      : PAYMENT_STATUS.PENDING,
    amountPaise: payment.amountPaise,
    currency: payment.currency,
    paymentId: payment._id,
    provider: payment.provider,
    providerRef: payment.providerPaymentId || payment.providerOrderId || null,
    paidAt: payment.status === 'paid' ? (order.payment?.paidAt || new Date()) : (order.payment?.paidAt || null),
<<<<<<< HEAD
    refundPaise: payment.refundedPaise || 0,
    refundRef: payment.providerRefundId || null,
=======
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
  };
  await order.save();
}

export async function createOrderPayment({ actor, orderId, method = 'online' }) {
  const order = await Order.findById(orderId);
  if (!order) throw ApiError.notFound('ORDER_NOT_FOUND', 'Order not found');
  assertCanAccess(actor, order);
  if (actor.role !== ROLES.CUSTOMER) throw ApiError.forbidden('FORBIDDEN', 'Only the customer can create a payment');
  if ([ORDER_STATUS.CANCELLED].includes(order.status)) throw ApiError.conflict('ORDER_NOT_PAYABLE', 'Cancelled order cannot be paid');
  if ((order.payment?.method || 'cod') !== 'online') throw ApiError.badRequest('NOT_ONLINE_ORDER', 'Only online orders can be paid online');
  if (method !== 'online') throw ApiError.badRequest('INVALID_METHOD', 'Only online payment creation is supported');

  const active = await Payment.findOne({ order: order._id, method: 'online', status: { $in: ['created', 'pending', 'paid'] } }).sort({ createdAt: -1 });
  if (active) {
    await syncOrderPaymentSummary(order, active);
    return { payment: active, order, replayed: true };
  }

<<<<<<< HEAD
  const prev = await Payment.findOne({ order: order._id, method: 'online' }).sort({ attempt: -1, createdAt: -1 });
  const attempt = (prev?.attempt || 0) + 1;

  const amountPaise = orderAmountPaise(order);
  const provider = env.PAYMENT_PROVIDER;
  const providerOrderId = provider === 'mock' ? `mock_order_${order._id}_${Date.now()}_${attempt}` : null;

=======
  const amountPaise = orderAmountPaise(order);
  const provider = env.PAYMENT_PROVIDER;
  const providerOrderId = provider === 'mock' ? `mock_order_${order._id}_${Date.now()}` : null;

>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
  if (provider === 'razorpay') {
    const auth = Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64');
    const resp = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: amountPaise, currency: order.payment?.currency || 'INR', receipt: String(order.orderNumber), notes: { orderId: String(order._id) } }),
    });
    const payload = await resp.json().catch(() => ({}));
    if (!resp.ok || !payload?.id) throw ApiError.badGateway('PAYMENT_PROVIDER_ERROR', 'Razorpay order creation failed', { providerStatus: resp.status });
    const payment = await Payment.create({
      order: order._id, customer: order.customer, method: 'online', provider: 'razorpay',
<<<<<<< HEAD
      providerOrderId: payload.id, amountPaise, currency: payload.currency || 'INR', status: 'created', attempt,
=======
      providerOrderId: payload.id, amountPaise, currency: payload.currency || 'INR', status: 'created', attempt: 1,
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
    });
    await syncOrderPaymentSummary(order, payment);
    return { payment, order, replayed: false };
  }

  const payment = await Payment.create({
    order: order._id,
    customer: order.customer,
    method: 'online',
    provider: 'mock',
    providerOrderId,
    amountPaise,
    currency: order.payment?.currency || env.PAYMENT_CURRENCY || 'INR',
    status: 'created',
<<<<<<< HEAD
    attempt,
=======
    attempt: 1,
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
  });
  await syncOrderPaymentSummary(order, payment);
  return { payment, order, replayed: false };
}

export function buildMockCheckout({ payment }) {
  return {
    paymentId: String(payment._id),
    providerOrderId: payment.providerOrderId,
    amountPaise: payment.amountPaise,
    currency: payment.currency,
    checkoutUrl: `/mock-checkout/${payment._id}`,
  };
}

export async function getPaymentCheckoutInfo({ actor, orderId }) {
  const { payment, order } = await getOrderPayment({ actor, orderId });
  if (!payment) throw ApiError.notFound('PAYMENT_NOT_FOUND', 'Payment not found');
  return { payment, order, checkout: payment.provider === 'mock' ? buildMockCheckout({ payment }) : { providerOrderId: payment.providerOrderId, provider: payment.provider, amountPaise: payment.amountPaise, currency: payment.currency, keyId: env.RAZORPAY_KEY_ID || null } };
}

export async function processWebhook({ provider, rawBody, signature, parsedBody }) {
  if (provider === 'mock') {
    if (!verifyMockWebhookSignature(rawBody, signature)) {
      throw ApiError.unauthorized('INVALID_WEBHOOK_SIGNATURE', 'Invalid webhook signature');
    }
  } else if (provider === 'razorpay') {
    if (!verifyRazorpayWebhookSignature(rawBody, signature)) {
      throw ApiError.unauthorized('INVALID_WEBHOOK_SIGNATURE', 'Invalid webhook signature');
    }
  } else {
    throw ApiError.badRequest('UNSUPPORTED_PROVIDER', 'Unsupported payment provider');
  }

  const body = parsedBody || JSON.parse(rawBody);
  const eventId = String(body.eventId || body?.payload?.payment?.entity?.id && `${body.type || 'evt'}:${body.payload.payment.entity.id}` || body?.id || '');
  if (!eventId) throw ApiError.badRequest('INVALID_WEBHOOK', 'Missing event id');

  try {
    await PaymentEvent.create({ provider, eventId, type: body.type || null, payload: body, signatureValid: true, status: 'received' });
  } catch (err) {
    if (err?.code === 11000) {
      const existing = await PaymentEvent.findOne({ provider, eventId }).lean();
      return { replayed: true, eventId, status: existing?.status || 'ignored' };
    }
    throw err;
  }

  const providerOrderId = body.providerOrderId || body?.payload?.payment?.entity?.order_id || null;
  const providerPaymentId = body.providerPaymentId || body?.payload?.payment?.entity?.id || null;
  const amountPaise = body.amountPaise ?? body?.payload?.payment?.entity?.amount ?? null;
  const currency = body.currency || body?.payload?.payment?.entity?.currency || 'INR';
  const eventType = body.type || '';
  const failureReason = body.failureReason || body?.payload?.payment?.entity?.error_description || null;

  const payment = providerOrderId
    ? await Payment.findOne({ provider, providerOrderId })
    : providerPaymentId ? await Payment.findOne({ provider, providerPaymentId }) : null;

  if (!payment) {
    await PaymentEvent.updateOne({ provider, eventId }, { $set: { status: 'ignored', processedAt: new Date(), error: 'payment_not_found' } });
    return { replayed: false, ignored: true, reason: 'payment_not_found' };
  }

  if (amountPaise != null && Number(amountPaise) !== Number(payment.amountPaise)) {
    await PaymentEvent.updateOne({ provider, eventId }, { $set: { payment: payment._id, status: 'failed', processedAt: new Date(), error: 'amount_mismatch' } });
    payment.status = 'failed';
    payment.failureReason = 'amount_mismatch';
    await payment.save();
    const order = await Order.findById(payment.order);
    if (order) await syncOrderPaymentSummary(order, payment);
    return { replayed: false, flagged: true, reason: 'amount_mismatch' };
  }
  if (currency && String(currency).toUpperCase() !== String(payment.currency).toUpperCase()) {
    await PaymentEvent.updateOne({ provider, eventId }, { $set: { payment: payment._id, status: 'failed', processedAt: new Date(), error: 'currency_mismatch' } });
    payment.status = 'failed';
    payment.failureReason = 'currency_mismatch';
    await payment.save();
    const order = await Order.findById(payment.order);
    if (order) await syncOrderPaymentSummary(order, payment);
    return { replayed: false, flagged: true, reason: 'currency_mismatch' };
  }

  if (eventType === 'payment.captured' || eventType === 'payment.authorized' || eventType === 'order.paid') {
    const updated = await Payment.findOneAndUpdate(
      { _id: payment._id, status: { $in: ['created', 'pending', 'failed'] } },
      { $set: { status: 'paid', providerPaymentId: providerPaymentId || payment.providerPaymentId, failureReason: null } },
      { returnDocument: 'after' },
    );
    const finalPayment = updated || await Payment.findById(payment._id);
    const order = await Order.findById(finalPayment.order);
    if (order) {
      order.payment.status = PAYMENT_STATUS.PAID;
      order.payment.amountPaise = finalPayment.amountPaise;
      order.payment.currency = finalPayment.currency;
      order.payment.paymentId = finalPayment._id;
      order.payment.provider = finalPayment.provider;
      order.payment.providerRef = finalPayment.providerPaymentId || finalPayment.providerOrderId;
      order.payment.paidAt = order.payment.paidAt || new Date();
      await order.save();
    }
    // Settle any outstanding COD cancellation dues for this customer once an online payment is paid.
    try {
      const { OutstandingDue } = await import('../models/outstandingDue.model.js');
<<<<<<< HEAD
      if (finalPayment.reason === 'due_settlement') {
          await OutstandingDue.updateMany({ customer: finalPayment.customer, order: finalPayment.order, status: 'pending' }, { $set: { status: 'settled', settledAt: new Date(), settledPayment: finalPayment._id } });
        }
=======
      await OutstandingDue.updateMany({ customer: finalPayment.customer, status: 'pending' }, { $set: { status: 'settled', settledAt: new Date() } });
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
    } catch (e) { console.error('[payment] failed to settle dues', e); }
    await PaymentEvent.updateOne({ provider, eventId }, { $set: { payment: finalPayment._id, status: 'processed', processedAt: new Date() } });
    return { replayed: false, processed: true, paymentStatus: finalPayment.status };
  }

  if (eventType === 'payment.failed') {
    const updated = await Payment.findOneAndUpdate(
      { _id: payment._id, status: { $in: ['created', 'pending'] } },
      { $set: { status: 'failed', providerPaymentId: providerPaymentId || payment.providerPaymentId, failureReason: failureReason || 'payment_failed' } },
      { returnDocument: 'after' },
    );
    const finalPayment = updated || await Payment.findById(payment._id);
    const order = await Order.findById(finalPayment.order);
    if (order) await syncOrderPaymentSummary(order, finalPayment);
    await PaymentEvent.updateOne({ provider, eventId }, { $set: { payment: finalPayment._id, status: 'processed', processedAt: new Date() } });
    return { replayed: false, processed: true, paymentStatus: finalPayment.status };
  }

  if (eventType === 'refund.processed') {
    const refundAmount = Number(body.refundAmountPaise ?? body?.payload?.refund?.entity?.amount ?? 0);
    const nextRefunded = Math.min(payment.amountPaise, (payment.refundedPaise || 0) + refundAmount);
    const nextStatus = nextRefunded >= payment.amountPaise ? 'refunded' : 'partially_refunded';
    const finalPayment = await Payment.findByIdAndUpdate(payment._id, { $set: { refundedPaise: nextRefunded, status: nextStatus } }, { returnDocument: 'after' });
    const order = await Order.findById(payment.order);
    if (order) await syncOrderPaymentSummary(order, finalPayment);
    await PaymentEvent.updateOne({ provider, eventId }, { $set: { payment: payment._id, status: 'processed', processedAt: new Date() } });
    return { replayed: false, processed: true, paymentStatus: finalPayment.status };
  }

  await PaymentEvent.updateOne({ provider, eventId }, { $set: { payment: payment._id, status: 'ignored', processedAt: new Date() } });
  return { replayed: false, ignored: true };
}

<<<<<<< HEAD
export async function handleMockGatewayAction({ actor, paymentId, action }) {
  if (env.PAYMENT_PROVIDER !== 'mock' || env.NODE_ENV === 'production') {
    throw ApiError.notFound('NOT_FOUND', 'Route not found');
  }
  const payment = await Payment.findById(paymentId);
  if (!payment) throw ApiError.notFound('PAYMENT_NOT_FOUND', 'Payment not found');
  if (!actor || !sameId(payment.customer, actor._id)) {
    throw ApiError.forbidden('ORDER_ACCESS_DENIED', 'You can only act on your own payment');
  }
=======
export async function handleMockGatewayAction({ paymentId, action }) {
  const payment = await Payment.findById(paymentId);
  if (!payment) throw ApiError.notFound('PAYMENT_NOT_FOUND', 'Payment not found');
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
  if (payment.provider !== 'mock') throw ApiError.badRequest('INVALID_PROVIDER', 'Not a mock payment');
  if (payment.status === 'paid') return { payment, replayed: true };

  const eventId = `mock_evt_${payment._id}_${action}_${payment.attempt}_${Date.now()}`;
  const body = JSON.stringify({
    eventId,
    type: action === 'success' ? 'payment.captured' : 'payment.failed',
    providerOrderId: payment.providerOrderId,
    providerPaymentId: `mock_pay_${payment._id}`,
    amountPaise: payment.amountPaise,
    currency: payment.currency,
    failureReason: action === 'success' ? null : 'Mock checkout failure',
  });
  const signature = signMock(body);
<<<<<<< HEAD
  // Result is delivered only through signed webhook processing.
=======
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
  return processWebhook({ provider: 'mock', rawBody: body, signature, parsedBody: JSON.parse(body) });
}

export async function createRefund({ actor, orderId, amountPaise, reason }) {
  if (actor.role !== ROLES.ADMIN) throw ApiError.forbidden('FORBIDDEN', 'Only admin can refund');
  if (!reason || String(reason).trim().length < 3) throw ApiError.badRequest('REASON_REQUIRED', 'Refund reason is required');
  const order = await Order.findById(orderId);
  if (!order) throw ApiError.notFound('ORDER_NOT_FOUND', 'Order not found');
  const payment = order.payment?.paymentId ? await Payment.findById(order.payment.paymentId) : await Payment.findOne({ order: order._id, method: 'online' }).sort({ createdAt: -1 });
  if (!payment) throw ApiError.notFound('PAYMENT_NOT_FOUND', 'Payment not found');
  if (payment.status !== 'paid' && payment.status !== 'partially_refunded') throw ApiError.conflict('PAYMENT_NOT_REFUNDABLE', 'Payment is not refundable in its current state');
  const remaining = payment.amountPaise - (payment.refundedPaise || 0);
  const refundPaise = amountPaise == null ? remaining : Number(amountPaise);
  if (!Number.isInteger(refundPaise) || refundPaise <= 0) throw ApiError.badRequest('INVALID_REFUND_AMOUNT', 'Refund amount must be a positive integer paise amount');
  if (refundPaise > remaining) throw ApiError.badRequest('REFUND_EXCEEDS_BALANCE', 'Refund exceeds paid minus refunded amount');

  if (payment.provider === 'mock') {
    const raw = JSON.stringify({ eventId: `mock_refund_${payment._id}_${refundPaise}_${payment.refundedPaise || 0}`, type: 'refund.processed', providerOrderId: payment.providerOrderId, providerPaymentId: payment.providerPaymentId, refundAmountPaise: refundPaise, amountPaise: payment.amountPaise, currency: payment.currency });
    await processWebhook({ provider: 'mock', rawBody: raw, signature: signMock(raw), parsedBody: JSON.parse(raw) });
    return Payment.findById(payment._id);
  }

  const auth = Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64');
  const resp = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(payment.providerPaymentId)}/refund`, {
    method: 'POST', headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: refundPaise, notes: { reason: String(reason).slice(0, 200), orderId: String(order._id) } }),
  });
  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok) throw ApiError.badGateway('PAYMENT_PROVIDER_ERROR', 'Razorpay refund failed', { providerStatus: resp.status, payload });
  const nextRefunded = Math.min(payment.amountPaise, (payment.refundedPaise || 0) + refundPaise);
  const nextStatus = nextRefunded >= payment.amountPaise ? 'refunded' : 'partially_refunded';
  const updated = await Payment.findByIdAndUpdate(payment._id, { $set: { refundedPaise: nextRefunded, status: nextStatus } }, { returnDocument: 'after' });
  const orderNow = await Order.findById(order._id);
  if (orderNow) await syncOrderPaymentSummary(orderNow, updated);
  return updated;
<<<<<<< HEAD
}

export { syncOrderPaymentSummary };


export async function verifyPayment({ actor, orderId }) {
  const order = await Order.findById(orderId);
  if (!order) throw ApiError.notFound('ORDER_NOT_FOUND', 'Order not found');
  assertCanAccess(actor, order);
  const payment = order.payment?.paymentId ? await Payment.findById(order.payment.paymentId) : await Payment.findOne({ order: order._id }).sort({ createdAt: -1 });
  if (!payment) throw ApiError.notFound('PAYMENT_NOT_FOUND', 'Payment not found');

  if (payment.provider === 'razorpay' && payment.providerPaymentId && env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET) {
    const auth = Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64');
    const resp = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(payment.providerPaymentId)}`, { headers: { Authorization: `Basic ${auth}` } });
    const fetched = await resp.json().catch(() => ({}));
    if (resp.ok && fetched?.status === 'captured' && Number(fetched.amount) === Number(payment.amountPaise)) {
      await Payment.findOneAndUpdate({ _id: payment._id, status: { $in: ['created','pending','failed'] } }, { $set: { status: 'paid', providerPaymentId: fetched.id } });
      const updated = await Payment.findById(payment._id);
      const o = await Order.findById(order._id);
      if (o && updated) await syncOrderPaymentSummary(o, updated);
    }
  }
  return { payment: await Payment.findById(payment._id), order: (await Order.findById(orderId))?.toJSON() };
=======
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
}

export { syncOrderPaymentSummary };
