<<<<<<< HEAD
import { env } from '../config/env.js';
import { createOrderPayment, getOrderPayment, getPaymentCheckoutInfo, handleMockGatewayAction, processWebhook, verifyPayment } from '../services/payment.service.js';
=======
import { createOrderPayment, getOrderPayment, getPaymentCheckoutInfo, handleMockGatewayAction, processWebhook } from '../services/payment.service.js';
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
import { getCurrentOrderOtpForCustomer, adminOverrideOrderOtp } from '../services/otp.service.js';
import { Earning } from '../models/earning.model.js';
import { LedgerEntry } from '../models/ledgerEntry.model.js';
import { Payment } from '../models/payment.model.js';
import { ApiError } from '../utils/ApiError.js';
import { ROLES } from '../constants/roles.js';

export async function createPayment(req, res) {
  const { payment, order, replayed } = await createOrderPayment({ actor: req.user, orderId: req.validated.params.orderId, method: 'online' });
  const info = await getPaymentCheckoutInfo({ actor: req.user, orderId: req.validated.params.orderId });
  res.status(replayed ? 200 : 201).json({ success: true, data: { payment: payment.toJSON ? payment.toJSON() : payment, order: order.toJSON ? order.toJSON() : order, checkout: info.checkout, replayed } });
}

export async function getPayment(req, res) {
  const data = await getOrderPayment({ actor: req.user, orderId: req.validated.params.orderId });
  res.status(200).json({ success: true, data });
}

export async function mockGateway(req, res) {
<<<<<<< HEAD
  if (env.PAYMENT_PROVIDER !== 'mock' || env.NODE_ENV === 'production') {
    throw ApiError.notFound('NOT_FOUND', 'Route not found');
  }
  const result = await handleMockGatewayAction({ actor: req.user, paymentId: req.params.paymentId, action: req.body?.action });
=======
  const result = await handleMockGatewayAction({ paymentId: req.params.paymentId, action: req.body?.action });
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
  res.status(200).json({ success: true, data: result });
}

export async function webhook(req, res) {
  const provider = req.params.provider;
  const signature = req.header('x-mock-signature') || req.header('x-razorpay-signature') || '';
  const rawBody = req.rawBody || JSON.stringify(req.body || {});
  const result = await processWebhook({ provider, rawBody, signature, parsedBody: req.body });
  res.status(200).json({ success: true, data: result });
<<<<<<< HEAD
}

export async function verifyPaymentHandler(req, res) {
  const result = await verifyPayment({ actor: req.user, orderId: req.validated.params.orderId });
  res.status(200).json({ success: true, data: result });
=======
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
}

export async function getOrderOtp(req, res) {
  const otp = await getCurrentOrderOtpForCustomer({ actor: req.user, orderId: req.validated.params.orderId });
  res.status(200).json({ success: true, data: { otp } });
}

export async function overrideOrderOtp(req, res) {
  const result = await adminOverrideOrderOtp({
    actor: req.user,
    orderId: req.validated.params.orderId,
    purpose: req.validated.body.purpose,
    reason: req.validated.body.reason,
  });
  res.status(200).json({ success: true, data: result });
}

export async function myEarnings(req, res) {
  if (req.user.role !== ROLES.DRIVER) throw ApiError.forbidden('FORBIDDEN', 'Only drivers can view earnings');
  const [earnings, ledgerAgg] = await Promise.all([
    Earning.find({ driver: req.user._id }).sort({ earnedAt: -1 }).limit(100),
    LedgerEntry.aggregate([
      { $match: { driver: req.user._id } },
      { $group: { _id: '$type', total: { $sum: '$amountPaise' }, count: { $sum: 1 } } },
    ]),
  ]);
  const total = earnings.reduce((sum, e) => sum + (e.amount || 0), 0);
  const walletBalancePaise = (ledgerAgg || []).reduce((sum, r) => sum + (r.total || 0), 0);
  res.status(200).json({ success: true, data: { total, currency: 'INR', count: earnings.length, earnings, walletBalancePaise, ledgerSummary: ledgerAgg } });
}

export async function myWallet(req, res) {
  if (req.user.role !== ROLES.DRIVER) throw ApiError.forbidden('FORBIDDEN', 'Only drivers can view wallet');
  const entries = await LedgerEntry.find({ driver: req.user._id }).sort({ createdAt: -1 }).limit(100);
<<<<<<< HEAD
  const { getWalletBalancePaise } = await import('../services/wallet.service.js');
  const balancePaise = await getWalletBalancePaise(req.user._id);
  res.status(200).json({ success: true, data: { balancePaise, currency: 'INR', entries } });
}

export async function requestPayout(req, res) {
  if (req.user.role !== ROLES.DRIVER) throw ApiError.forbidden('FORBIDDEN', 'Only drivers can request payout');
  const amountPaise = Number(req.body?.amountPaise);
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) throw ApiError.badRequest('INVALID_AMOUNT', 'amountPaise must be a positive integer');

  const key = req.header('Idempotency-Key') || null;
  const payoutRef = key ? `payout:${req.user._id}:${key}` : `payout:${req.user._id}:${Date.now()}:${Math.random()}`;

  const { requestPayoutAtomic } = await import('../services/wallet.service.js');
  const result = await requestPayoutAtomic({ driverId: req.user._id, amountPaise, currency: 'INR', payoutRef });
  return res.status(201).json({ success: true, data: { payout: result.payout, balancePaise: result.balancePaise, replayed: result.replayed || false } });
}

export async function markPayoutPaid(req, res) {
  if (req.user.role !== ROLES.ADMIN) throw ApiError.forbidden('FORBIDDEN', 'Only admin can mark payout paid');
  const { payoutId } = req.validated.params;
  const entry = await LedgerEntry.findOne({ _id: payoutId, type: 'payout' });
  if (!entry) throw ApiError.notFound('PAYOUT_NOT_FOUND', 'Payout not found');
  entry.meta = { ...(entry.meta || {}), status: 'paid', paidAt: new Date().toISOString() };
  entry.note = entry.note || 'Payout request';
  await entry.save();
  res.status(200).json({ success: true, data: { payout: entry } });
}

=======
  const balancePaise = entries.reduce((sum, e) => sum + (e.amountPaise || 0), 0);
  res.status(200).json({ success: true, data: { balancePaise, currency: 'INR', entries } });
}

>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
export async function adminRefund(req, res) {
  const { createRefund } = await import('../services/payment.service.js');
  const payment = await createRefund({ actor: req.user, orderId: req.validated.params.orderId, amountPaise: req.body?.amountPaise, reason: req.body?.reason });
  res.status(200).json({ success: true, data: { payment } });
<<<<<<< HEAD
}

export async function settleDues(req, res) {
  if (env.PAYMENT_PROVIDER !== 'mock' || env.NODE_ENV === 'production') {
    throw ApiError.notFound('NOT_FOUND', 'Route not found');
  }
  const { OutstandingDue } = await import('../models/outstandingDue.model.js');
  const due = await OutstandingDue.findOne({ customer: req.user._id, status: 'pending' });
  if (!due) return res.status(200).json({ success: true, data: { settled: false, message: 'No outstanding due' } });

  // Create an online payment for the due amount; due is cleared only when signed webhook marks it paid.
  const existing = await Payment.findOne({ order: due.order, method: 'online', reason: 'due_settlement', status: { $in: ['created', 'pending', 'paid'] } }).sort({ createdAt: -1 });
  let payment = existing;
  if (!payment) {
    payment = await Payment.create({
      order: due.order,
      customer: req.user._id,
      method: 'online',
      provider: 'mock',
      providerOrderId: `mock_due_${due._id}_${Date.now()}`,
      amountPaise: due.amountPaise,
      currency: due.currency || 'INR',
      status: 'created',
      attempt: 1,
      reason: 'due_settlement',
    });
  }
  if (payment.status === 'paid') {
    due.status = 'settled';
    due.settledAt = due.settledAt || new Date();
    await due.save();
    return res.status(200).json({ success: true, data: { settled: true, due } });
  }

  const { buildMockCheckout } = await import('../services/payment.service.js');
  res.status(200).json({ success: true, data: { settled: false, due, payment, checkout: buildMockCheckout({ payment }) } });
}

export async function refundPaymentById(req, res) {
  if (req.user.role !== ROLES.ADMIN) throw ApiError.forbidden('FORBIDDEN', 'Only admin can refund');
  const payment = await Payment.findById(req.validated.params.paymentId);
  if (!payment) throw ApiError.notFound('PAYMENT_NOT_FOUND', 'Payment not found');
  const { createRefund } = await import('../services/payment.service.js');
  const updated = await createRefund({ actor: req.user, orderId: String(payment.order), amountPaise: req.body?.amountPaise, reason: req.body?.reason });
  res.status(200).json({ success: true, data: { payment: updated } });
}


export async function submitRating(req, res) {
  if (req.user.role !== ROLES.CUSTOMER) throw ApiError.forbidden('FORBIDDEN', 'Only customers can rate');
  const order = await (await import('../models/order.model.js')).Order.findById(req.validated.params.orderId);
  if (!order) throw ApiError.notFound('ORDER_NOT_FOUND', 'Order not found');
  if (String(order.customer) !== String(req.user._id)) throw ApiError.forbidden('ORDER_ACCESS_DENIED', 'Not your order');
  if (order.status !== 'delivered') throw ApiError.conflict('ORDER_NOT_DELIVERED', 'You can rate only after delivery');
  if (!order.driver) throw ApiError.conflict('NO_DRIVER', 'Order has no driver');
  const stars = Number(req.body?.stars);
  const comment = req.body?.comment == null ? null : String(req.body.comment).slice(0, 300);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw ApiError.badRequest('INVALID_RATING', 'stars must be an integer 1-5');
  const { Rating } = await import('../models/rating.model.js');
  try {
    const rating = await Rating.create({ order: order._id, customer: req.user._id, driver: order.driver, stars, comment });
    const { DriverProfile } = await import('../models/driverProfile.model.js');
    const profile = await DriverProfile.findOneAndUpdate(
      { user: order.driver },
      { $inc: { ratingSum: stars, ratingCount: 1 } },
      { returnDocument: 'after' },
    );
    if (profile) {
      profile.ratingAverage = profile.ratingCount > 0 ? Number((profile.ratingSum / profile.ratingCount).toFixed(2)) : 0;
      await profile.save();
    }
    return res.status(201).json({ success: true, data: { rating } });
  } catch (err) {
    if (err?.code === 11000) throw ApiError.conflict('RATING_EXISTS', 'Order already rated');
    throw err;
  }
}


export async function createIssue(req, res) {
  const order = await (await import('../models/order.model.js')).Order.findById(req.validated.params.orderId);
  if (!order) throw ApiError.notFound('ORDER_NOT_FOUND', 'Order not found');
  const role = req.user.role;
  const isOwner = role === ROLES.CUSTOMER && String(order.customer) === String(req.user._id);
  const isDriver = role === ROLES.DRIVER && order.driver && String(order.driver) === String(req.user._id);
  if (!isOwner && !isDriver) throw ApiError.forbidden('ORDER_ACCESS_DENIED', 'Not allowed');
  const { type, message, lat, lng } = req.body || {};
  const allowed = ['sos','payment','driver_behaviour','other'];
  if (!allowed.includes(type)) throw ApiError.badRequest('INVALID_ISSUE_TYPE', 'Invalid issue type');
  if (!message || String(message).trim().length < 2) throw ApiError.badRequest('INVALID_MESSAGE', 'Message is required');
  const { Issue } = await import('../models/issue.model.js');
  const issue = await Issue.create({ order: order._id, reporter: req.user._id, reporterRole: role, type, message: String(message).slice(0,500), lat: lat ?? null, lng: lng ?? null, status: 'open' });

  // notify admins via socket + notification
  try {
    const { getIO } = await import('../sockets/index.js');
    getIO()?.to('admins').emit('issue:created', { issueId: String(issue._id), orderId: String(order._id), type, message: issue.message, reporterRole: role, createdAt: issue.createdAt });
  } catch {}
  try {
    const { Notification } = await import('../models/notification.model.js');
    const { User } = await import('../models/user.model.js');
    const admins = await User.find({ role: ROLES.ADMIN }).select('_id').lean();
    await Promise.all(admins.map((a) => Notification.create({ user: a._id, type: 'issue_created', title: type === 'sos' ? 'SOS reported' : 'Support issue reported', message: issue.message.slice(0, 120), data: { orderId: order._id } })));
  } catch (e) { console.error('[issue] notify failed', e); }

  res.status(201).json({ success: true, data: { issue } });
}

export async function listIssues(req, res) {
  if (req.user.role !== ROLES.ADMIN) throw ApiError.forbidden('FORBIDDEN', 'Admin only');
  const { status } = req.query || {};
  const page = Math.max(1, Number(req.query?.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query?.limit || 20)));
  const filter = {};
  if (status) filter.status = status;
  const { Issue } = await import('../models/issue.model.js');
  const [items, total] = await Promise.all([
    Issue.find(filter).sort({ createdAt: -1 }).skip((page-1)*limit).limit(limit).lean(),
    Issue.countDocuments(filter),
  ]);
  res.status(200).json({ success: true, data: { issues: items, page, limit, total } });
}

export async function resolveIssue(req, res) {
  if (req.user.role !== ROLES.ADMIN) throw ApiError.forbidden('FORBIDDEN', 'Admin only');
  const { Issue } = await import('../models/issue.model.js');
  const issue = await Issue.findById(req.validated.params.issueId);
  if (!issue) throw ApiError.notFound('ISSUE_NOT_FOUND', 'Issue not found');
  issue.status = 'resolved';
  issue.resolutionNote = req.body?.resolutionNote ? String(req.body.resolutionNote).slice(0,500) : null;
  issue.resolvedBy = req.user._id;
  issue.resolvedAt = new Date();
  await issue.save();
  res.status(200).json({ success: true, data: { issue } });
=======
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
}
