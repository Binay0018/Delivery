import { createOrderPayment, getOrderPayment, getPaymentCheckoutInfo, handleMockGatewayAction, processWebhook } from '../services/payment.service.js';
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
  const result = await handleMockGatewayAction({ paymentId: req.params.paymentId, action: req.body?.action });
  res.status(200).json({ success: true, data: result });
}

export async function webhook(req, res) {
  const provider = req.params.provider;
  const signature = req.header('x-mock-signature') || req.header('x-razorpay-signature') || '';
  const rawBody = req.rawBody || JSON.stringify(req.body || {});
  const result = await processWebhook({ provider, rawBody, signature, parsedBody: req.body });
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

export async function adminRefund(req, res) {
  const { createRefund } = await import('../services/payment.service.js');
  const payment = await createRefund({ actor: req.user, orderId: req.validated.params.orderId, amountPaise: req.body?.amountPaise, reason: req.body?.reason });
  res.status(200).json({ success: true, data: { payment } });
}

export async function settleDues(req, res) {
  const { OutstandingDue } = await import('../models/outstandingDue.model.js');
  const due = await OutstandingDue.findOne({ customer: req.user._id, status: 'pending' });
  if (!due) return res.status(200).json({ success: true, data: { settled: false, message: 'No outstanding due' } });
  // Mock settlement (represents online payment of due). In real flow this would be a payment.
  due.status = 'settled';
  due.settledAt = new Date();
  await due.save();
  res.status(200).json({ success: true, data: { settled: true, due } });
}
