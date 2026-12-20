import { env } from '../config/env.js';
import { createOrderPayment, getOrderPayment, getPaymentCheckoutInfo, handleMockGatewayAction, processWebhook, verifyPayment } from '../services/payment.service.js';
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
  if (env.PAYMENT_PROVIDER !== 'mock' || env.NODE_ENV === 'production') {
    throw ApiError.notFound('NOT_FOUND', 'Route not found');
  }
  const result = await handleMockGatewayAction({ actor: req.user, paymentId: req.params.paymentId, action: req.body?.action });
  res.status(200).json({ success: true, data: result });
}

export async function webhook(req, res) {
  const provider = req.params.provider;
  const signature = req.header('x-mock-signature') || req.header('x-razorpay-signature') || '';
  const rawBody = req.rawBody || JSON.stringify(req.body || {});
  const result = await processWebhook({ provider, rawBody, signature, parsedBody: req.body });
  res.status(200).json({ success: true, data: result });
}

export async function verifyPaymentHandler(req, res) {
  const result = await verifyPayment({ actor: req.user, orderId: req.validated.params.orderId });
  res.status(200).json({ success: true, data: result });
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
  const balancePaise = entries.reduce((sum, e) => sum + (e.amountPaise || 0), 0);
  res.status(200).json({ success: true, data: { balancePaise, currency: 'INR', entries } });
}

export async function requestPayout(req, res) {
  if (req.user.role !== ROLES.DRIVER) throw ApiError.forbidden('FORBIDDEN', 'Only drivers can request payout');
  const amountPaise = Number(req.body?.amountPaise);
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) throw ApiError.badRequest('INVALID_AMOUNT', 'amountPaise must be a positive integer');

  // Atomic balance check + insert: use a transaction-like guard via aggregation + conditional insert.
  // For local mongo without transactions, do a best-effort atomic guard by creating a unique payout request idempotently.
  const key = req.header('Idempotency-Key') || null;
  const payoutRef = key ? `payout:${req.user._id}:${key}` : `payout:${req.user._id}:${Date.now()}:${Math.random()}`;

  // compute balance
  const agg = await LedgerEntry.aggregate([{ $match: { driver: req.user._id } }, { $group: { _id: null, total: { $sum: '$amountPaise' } } }]);
  const balancePaise = agg[0]?.total || 0;
  if (amountPaise > balancePaise) throw ApiError.badRequest('INSUFFICIENT_BALANCE', 'Payout cannot exceed wallet balance');

  try {
    const entry = await LedgerEntry.create({
      driver: req.user._id,
      order: null,
      type: 'payout',
      amountPaise: -Math.abs(amountPaise),
      currency: 'INR',
      note: 'Payout request',
      meta: { status: 'requested', payoutRef },
    });
    return res.status(201).json({ success: true, data: { payout: entry, balancePaise: balancePaise - amountPaise } });
  } catch (err) {
    if (err?.code === 11000) throw ApiError.conflict('PAYOUT_DUPLICATE', 'Duplicate payout request');
    throw err;
  }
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

export async function adminRefund(req, res) {
  const { createRefund } = await import('../services/payment.service.js');
  const payment = await createRefund({ actor: req.user, orderId: req.validated.params.orderId, amountPaise: req.body?.amountPaise, reason: req.body?.reason });
  res.status(200).json({ success: true, data: { payment } });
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
