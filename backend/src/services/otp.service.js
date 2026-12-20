import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { ORDER_STATUS } from '../constants/orderStatus.js';
import { ROLES } from '../constants/roles.js';
import { Order } from '../models/order.model.js';
import { ApiError } from '../utils/ApiError.js';
import { sameId } from '../utils/ids.js';
import { getProvider } from '../providers/index.js';

export const OTP_MAX_ATTEMPTS = 5;
export const OTP_PURPOSE = Object.freeze({
  PICKUP: 'pickup',
  DELIVERY: 'delivery',
});

export function purposeForStatus(status) {
  if (status === ORDER_STATUS.PICKED_UP) return OTP_PURPOSE.PICKUP;
  if (status === ORDER_STATUS.DELIVERED) return OTP_PURPOSE.DELIVERY;
  return null;
}

export function activeOtpStage(status) {
  if (status === ORDER_STATUS.ASSIGNED) return OTP_PURPOSE.PICKUP;
  if (status === ORDER_STATUS.PICKED_UP || status === ORDER_STATUS.IN_TRANSIT) return OTP_PURPOSE.DELIVERY;
  return null;
}

export function deriveOrderOtp({ orderId, purpose, nonce }) {
  const msg = `${String(orderId)}:${purpose}:${nonce}`;
  const digest = crypto.createHmac('sha256', env.OTP_SECRET).update(msg).digest();
  // Map to 4 digits deterministically (0-9999).
  const n = digest.readUInt32BE(0) % 10000;
  return String(n).padStart(4, '0');
}

function getEntry(order, purpose) {
  if (!order.otp) order.otp = {};
  if (!order.otp[purpose]) order.otp[purpose] = {};
  return order.otp[purpose];
}

function ensureEntryShape(entry) {
  return {
    nonce: entry?.nonce ?? null,
    attemptCount: entry?.attemptCount ?? 0,
    lockedAt: entry?.lockedAt ?? null,
    verifiedAt: entry?.verifiedAt ?? null,
    createdAt: entry?.createdAt ?? null,
  };
}

export function ensureOtpIssued(order, purpose, { regenerate = false } = {}) {
  const entry = getEntry(order, purpose);
  if (!regenerate && entry.nonce) return entry;
  entry.nonce = crypto.randomBytes(16).toString('hex');
  entry.attemptCount = 0;
  entry.lockedAt = null;
  entry.verifiedAt = null;
  entry.createdAt = new Date();
  return entry;
}

export async function sendOtpSms({ order, purpose }) {
  const entry = getEntry(order, purpose);
  if (!entry?.nonce) return null;
  const code = deriveOrderOtp({ orderId: order._id.toString(), purpose, nonce: entry.nonce });
  const sms = getProvider('sms');
  const to = order.recipient?.phone || null;
  if (sms?.adapter?.sendOtp) {
    return sms.adapter.sendOtp({ to, code, purpose, orderNumber: order.orderNumber });
  }
  console.log(`[otp] ${purpose} OTP for ${order.orderNumber} (${to || 'no-phone'}): ${code}`);
  return null;
}

export async function issueOrderOtp(order, purpose) {
  ensureOtpIssued(order, purpose, { regenerate: true });
  await sendOtpSms({ order, purpose });
  return getEntry(order, purpose);
}

export async function getCurrentOrderOtpForCustomer({ actor, orderId }) {
  if (actor.role !== ROLES.CUSTOMER) {
    throw ApiError.forbidden('FORBIDDEN', 'Only the customer can view the delivery OTP');
  }
  const order = await Order.findById(orderId).select('customer status orderNumber otp recipient');
  if (!order) throw ApiError.notFound('ORDER_NOT_FOUND', 'Order not found');
  if (!sameId(order.customer, actor._id)) {
    throw ApiError.forbidden('ORDER_ACCESS_DENIED', 'You can only view OTP for your own order');
  }
  const purpose = activeOtpStage(order.status);
  if (!purpose) {
    throw ApiError.conflict('OTP_NOT_AVAILABLE', 'OTP is only available while the order is assigned or in pickup/delivery progress', { status: order.status });
  }
  const entry = ensureEntryShape(order.otp?.[purpose]);
  if (!entry.nonce) {
    throw ApiError.conflict('OTP_NOT_READY', 'OTP has not been generated for this stage yet', { purpose });
  }
  const code = deriveOrderOtp({ orderId: order._id.toString(), purpose, nonce: entry.nonce });
  return {
    orderId: order._id.toString(),
    orderNumber: order.orderNumber,
    purpose,
    code,
    attemptCount: entry.attemptCount,
    attemptsRemaining: Math.max(0, OTP_MAX_ATTEMPTS - (entry.attemptCount || 0)),
    locked: Boolean(entry.lockedAt) || (entry.attemptCount || 0) >= OTP_MAX_ATTEMPTS,
    verifiedAt: entry.verifiedAt,
  };
}

function safeEqualCode(expected, provided) {
  const a = Buffer.from(String(expected));
  const b = Buffer.from(String(provided));
  if (a.length !== b.length) {
    // Compare against expected-length buffer to avoid length leak on content.
    const dummy = Buffer.alloc(a.length);
    crypto.timingSafeEqual(a, dummy);
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export async function assertAndConsumeOtpForTransition({ order, toStatus, otp }) {
  const purpose = purposeForStatus(toStatus);
  if (!purpose) return { purpose: null, skipped: true };

  const entry = ensureEntryShape(order.otp?.[purpose]);
  if (entry.lockedAt || (entry.attemptCount || 0) >= OTP_MAX_ATTEMPTS) {
    throw new ApiError(423, 'OTP_LOCKED', 'OTP is locked due to too many invalid attempts. Ask admin to override.', {
      purpose,
      attemptCount: entry.attemptCount || 0,
    });
  }
  if (!entry.nonce) {
    throw ApiError.conflict('OTP_NOT_READY', 'OTP has not been generated for this stage', { purpose });
  }
  if (!otp || String(otp).trim() === '') {
    throw ApiError.badRequest('OTP_REQUIRED', `A ${purpose} OTP is required for this status transition`, { purpose });
  }

  const expected = deriveOrderOtp({ orderId: order._id.toString(), purpose, nonce: entry.nonce });
  const provided = String(otp).trim();
  const ok = safeEqualCode(expected, provided);

  if (!ok) {
    const nextAttempts = (entry.attemptCount || 0) + 1;
    const shouldLock = nextAttempts >= OTP_MAX_ATTEMPTS;
    const update = {
      $set: { [`otp.${purpose}.attemptCount`]: nextAttempts },
    };
    if (shouldLock) update.$set[`otp.${purpose}.lockedAt`] = new Date();
    await Order.updateOne({ _id: order._id }, update);

    if (shouldLock) {
      throw new ApiError(423, 'OTP_LOCKED', 'OTP is locked due to too many invalid attempts. Ask admin to override.', {
        purpose,
        attemptCount: nextAttempts,
      });
    }
    throw ApiError.badRequest('OTP_INVALID', 'Invalid OTP code', {
      purpose,
      attemptsRemaining: Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts),
    });
  }

  return { purpose, verified: true };
}

export async function adminOverrideOrderOtp({ actor, orderId, purpose, reason }) {
  if (actor.role !== ROLES.ADMIN) {
    throw ApiError.forbidden('FORBIDDEN', 'Only admins can override OTP');
  }
  if (![OTP_PURPOSE.PICKUP, OTP_PURPOSE.DELIVERY].includes(purpose)) {
    throw ApiError.badRequest('INVALID_OTP_PURPOSE', 'Invalid OTP purpose');
  }
  if (!reason || String(reason).trim().length < 3) {
    throw ApiError.badRequest('REASON_REQUIRED', 'A reason is required for OTP override');
  }
  const order = await Order.findById(orderId);
  if (!order) throw ApiError.notFound('ORDER_NOT_FOUND', 'Order not found');

  const entry = getEntry(order, purpose);
  // Unlock and mark verified-by-override (so status transition can proceed via override path).
  entry.attemptCount = 0;
  entry.lockedAt = null;
  entry.verifiedAt = new Date();
  // Ensure nonce exists so code derivation remains consistent if queried.
  if (!entry.nonce) {
    entry.nonce = crypto.randomBytes(16).toString('hex');
    entry.createdAt = new Date();
  }

  order.statusHistory.push({
    status: order.status,
    changedBy: actor._id,
    changedAt: new Date(),
    note: `[OTP OVERRIDE:${purpose}] ${String(reason).trim().slice(0, 260)}`,
  });

  await order.save();
  return { orderId: order._id.toString(), purpose, overridden: true };
}

export function otpVerifiedSet(purpose, now = new Date()) {
  return { [`otp.${purpose}.verifiedAt`]: now };
}
