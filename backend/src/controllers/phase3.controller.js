import { createPaymentIntent, confirmMockPayment, markCodCollected } from '../services/payment.service.js';
import { sendOrderOtp, verifyOrderOtp } from '../services/otp.service.js';
import { Earning } from '../models/earning.model.js';
import { ApiError } from '../utils/ApiError.js';
import { ROLES } from '../constants/roles.js';

export async function createIntent(req, res) {
  const order = await createPaymentIntent({ actor: req.user, orderId: req.validated.params.orderId });
  res.status(200).json({ success: true, data: { order } });
}

export async function confirmPayment(req, res) {
  const order = await confirmMockPayment({ actor: req.user, orderId: req.validated.params.orderId });
  res.status(200).json({ success: true, data: { order } });
}

export async function collectCod(req, res) {
  const order = await markCodCollected({ actor: req.user, orderId: req.validated.params.orderId });
  res.status(200).json({ success: true, data: { order } });
}

export async function sendOtp(req, res) {
  const result = await sendOrderOtp({ actor: req.user, orderId: req.validated.params.orderId, purpose: req.validated.body.purpose });
  res.status(200).json({ success: true, data: result });
}

export async function verifyOtp(req, res) {
  const result = await verifyOrderOtp({ actor: req.user, orderId: req.validated.params.orderId, purpose: req.validated.body.purpose, code: req.validated.body.code });
  res.status(200).json({ success: true, data: result });
}

export async function myEarnings(req, res) {
  if (req.user.role !== ROLES.DRIVER) throw ApiError.forbidden('FORBIDDEN', 'Only drivers can view earnings');
  const earnings = await Earning.find({ driver: req.user._id }).sort({ earnedAt: -1 }).limit(100);
  const total = earnings.reduce((sum, e) => sum + (e.amount || 0), 0);
  res.status(200).json({ success: true, data: { total, currency: 'INR', count: earnings.length, earnings } });
}
