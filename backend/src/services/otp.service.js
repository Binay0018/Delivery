import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { ORDER_STATUS } from '../constants/orderStatus.js';
import { ROLES } from '../constants/roles.js';
import { Order } from '../models/order.model.js';
import { ApiError } from '../utils/ApiError.js';
import { sameId } from '../utils/ids.js';
import { getProvider } from '../providers/index.js';

const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;

function hashOtp(orderId, purpose, code) {
  return crypto.createHash('sha256').update(`${orderId}:${purpose}:${code}:${env.JWT_ACCESS_SECRET}`).digest('hex');
}
function randomOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function getEntry(order, purpose) {
  if (!order.otp) order.otp = {};
  if (!order.otp[purpose]) order.otp[purpose] = {};
  return order.otp[purpose];
}

export async function sendOrderOtp({ actor, orderId, purpose }) {
  if (!['pickup', 'delivery'].includes(purpose)) throw ApiError.badRequest('INVALID_OTP_PURPOSE', 'Invalid OTP purpose');
  const order = await Order.findById(orderId);
  if (!order) throw ApiError.notFound('ORDER_NOT_FOUND', 'Order not found');
  if (actor.role !== ROLES.DRIVER || !sameId(order.driver, actor._id)) {
    throw ApiError.forbidden('ORDER_ACCESS_DENIED', 'Only the assigned driver can request OTP');
  }
  if (purpose === 'pickup' && order.status !== ORDER_STATUS.ASSIGNED) {
    throw ApiError.conflict('INVALID_ORDER_STATE', 'Pickup OTP can be sent only for assigned orders');
  }
  if (purpose === 'delivery' && ![ORDER_STATUS.PICKED_UP, ORDER_STATUS.IN_TRANSIT].includes(order.status)) {
    throw ApiError.conflict('INVALID_ORDER_STATE', 'Delivery OTP can be sent only for picked up/in-transit orders');
  }

  const code = randomOtp();
  const entry = getEntry(order, purpose);
  entry.codeHash = hashOtp(order._id.toString(), purpose, code);
  entry.expiresAt = new Date(Date.now() + OTP_TTL_MS);
  entry.attempts = 0;
  entry.verifiedAt = null;
  entry.lastSentAt = new Date();
  await order.save();

  // Mock SMS provider: no real SMS. We log for local demo; never expose hash.
  const sms = getProvider('sms');
  if (sms?.adapter?.sendOtp) {
    await sms.adapter.sendOtp({ to: order.recipient?.phone, code, purpose, orderNumber: order.orderNumber });
  } else {
    console.log(`[otp] ${purpose} OTP for ${order.orderNumber} (${order.recipient?.phone || 'no-phone'}): ${code}`);
  }

  return { sent: true, purpose, expiresAt: entry.expiresAt, maskedPhone: order.recipient?.phone ? `***${String(order.recipient.phone).slice(-4)}` : null };
}

export async function verifyOrderOtp({ actor, orderId, purpose, code }) {
  if (!['pickup', 'delivery'].includes(purpose)) throw ApiError.badRequest('INVALID_OTP_PURPOSE', 'Invalid OTP purpose');
  const order = await Order.findById(orderId);
  if (!order) throw ApiError.notFound('ORDER_NOT_FOUND', 'Order not found');
  if (actor.role !== ROLES.DRIVER || !sameId(order.driver, actor._id)) {
    throw ApiError.forbidden('ORDER_ACCESS_DENIED', 'Only the assigned driver can verify OTP');
  }
  const entry = getEntry(order, purpose);
  if (!entry.codeHash || !entry.expiresAt) throw ApiError.badRequest('OTP_NOT_REQUESTED', 'Request an OTP first');
  if (entry.verifiedAt) return { verified: true, purpose, alreadyVerified: true };
  if (entry.expiresAt.getTime() < Date.now()) throw ApiError.badRequest('OTP_EXPIRED', 'OTP has expired');
  if (entry.attempts >= MAX_ATTEMPTS) throw ApiError.tooManyRequests?.('OTP_ATTEMPTS_EXCEEDED', 'Too many invalid OTP attempts') || ApiError.badRequest('OTP_ATTEMPTS_EXCEEDED', 'Too many invalid OTP attempts');

  const expected = hashOtp(order._id.toString(), purpose, String(code));
  if (expected !== entry.codeHash) {
    entry.attempts += 1;
    await order.save();
    throw ApiError.badRequest('OTP_INVALID', 'Invalid OTP');
  }

  entry.verifiedAt = new Date();
  await order.save();
  return { verified: true, purpose };
}
