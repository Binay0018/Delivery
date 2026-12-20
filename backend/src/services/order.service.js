import crypto from 'node:crypto';
import { env } from '../config/env.js';
import {
  ORDER_STATUS,
  canTransition,
  rolesAllowedForTransition,
} from '../constants/orderStatus.js';
import {
  DISPATCH_STATUS,
  DRIVER_APPROVAL_STATUS,
} from '../constants/driver.js';
import { ROLES } from '../constants/roles.js';
import { ORDER_EVENT_NAMES, orderEvents } from '../events/orderEvents.js';
import { PAYMENT_METHOD, PAYMENT_STATUS } from '../constants/payment.js';
import { assertAndConsumeOtpForTransition, ensureOtpIssued, issueOrderOtp, otpVerifiedSet, purposeForStatus, sendOtpSms } from './otp.service.js';
import { haversineMeters } from '../utils/geo.js';
import { DriverLocation } from '../models/driverLocation.model.js';
import { DriverProfile } from '../models/driverProfile.model.js';
import { Order } from '../models/order.model.js';
import { Earning } from '../models/earning.model.js';
import { LedgerEntry } from '../models/ledgerEntry.model.js';
import { OutstandingDue } from '../models/outstandingDue.model.js';
import { User } from '../models/user.model.js';
import { ApiError } from '../utils/ApiError.js';
import { idOf, sameId } from '../utils/ids.js';
import { rupeesToPaise } from '../utils/money.js';
import { deleteKey, getJson, setJson } from './cache.service.js';
import {
  cancelPendingOffersForOrder,
  dispatchOrder,
  releaseDriverOrderLock,
} from './dispatch.service.js';
import {
  attachQuoteToOrder,
  claimQuoteForOrder,
  priceOrderInput,
  releaseQuoteClaim,
} from './pricing.service.js';

const ORDER_POPULATE = [
  { path: 'customer', select: 'name email role' },
  { path: 'driver', select: 'name email role' },
];

// No 0/O or 1/I, so order numbers are easy to read aloud over the phone.
const ORDER_NUMBER_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ORDER_NUMBER_LENGTH = 6;
const ORDER_NUMBER_ATTEMPTS = 5;

// Only one timestamp field is set per progression status.
const TIMESTAMP_FIELD_BY_STATUS = Object.freeze({
  [ORDER_STATUS.PICKED_UP]: 'pickedUpAt',
  [ORDER_STATUS.DELIVERED]: 'deliveredAt',
});

const orderDetailCacheKey = (orderId) => `order:detail:${idOf(orderId)}`;

// Emitted after a successful write so the Socket.IO and notification layers
// can react without the order service depending on them.
function emitOrderUpdated(action, order, actorId) {
  orderEvents.emit(ORDER_EVENT_NAMES.UPDATED, {
    action,
    order,
    actorId: idOf(actorId),
  });
}

function generateOrderNumber(now = new Date()) {
  const datePart = now.toISOString().slice(0, 10).replaceAll('-', '');
  let suffix = '';
  for (let index = 0; index < ORDER_NUMBER_LENGTH; index += 1) {
    suffix += ORDER_NUMBER_ALPHABET[crypto.randomInt(ORDER_NUMBER_ALPHABET.length)];
  }
  return `LT-${datePart}-${suffix}`;
}

async function findOrderOrThrow(orderId) {
  const order = await Order.findById(orderId);
  if (!order) {
    throw ApiError.notFound('ORDER_NOT_FOUND', 'Order not found');
  }
  return order;
}

function assertTransitionAllowed(order, toStatus) {
  if (!canTransition(order.status, toStatus)) {
    throw ApiError.conflict(
      'INVALID_ORDER_STATUS_TRANSITION',
      `Cannot change order status from "${order.status}" to "${toStatus}"`,
      { from: order.status, to: toStatus },
    );
  }
}

function assertRoleAllowed(order, toStatus, role) {
  if (!rolesAllowedForTransition(order.status, toStatus).includes(role)) {
    throw ApiError.forbidden(
      'FORBIDDEN',
      'You do not have permission to perform this order transition',
    );
  }
}

function concurrentChangeError(fromStatus, toStatus) {
  return ApiError.conflict(
    'INVALID_ORDER_STATUS_TRANSITION',
    'The order was modified by another request; reload it and try again',
    { from: fromStatus, to: toStatus },
  );
}

export async function createOrder({ customerId, input }) {
  const now = new Date();

  const due = await OutstandingDue.findOne({ customer: customerId, status: 'pending' }).lean();
  if (due) {
    throw new ApiError(409, 'OUTSTANDING_DUE', 'Outstanding cancellation fee must be settled before creating a new booking', {
      amountPaise: due.amountPaise,
      orderId: String(due.order),
    });
  }
  const creationEntry = {
    status: ORDER_STATUS.PENDING,
    changedBy: customerId,
    changedAt: now,
    note: 'Order created',
  };

  let claimedQuote = null;
  let serviceType;
  let route;
  let pricing;

  if (input.quoteId) {
    claimedQuote = await claimQuoteForOrder({
      quoteId: input.quoteId,
      customerId,
      input,
      now,
    });
    serviceType = claimedQuote.serviceType;
    route = claimedQuote.route;
    pricing = claimedQuote.pricing;
  } else {
    const priced = await priceOrderInput({
      pickup: input.pickup,
      dropoff: input.dropoff,
      serviceType: input.serviceType,
      weightKg: input.parcel.weightKg ?? null,
    });
    serviceType = priced.serviceType;
    route = priced.route;
    pricing = priced.pricing;
  }

  let orderCreated = false;

  try {
    for (let attempt = 1; attempt <= ORDER_NUMBER_ATTEMPTS; attempt += 1) {
      try {
        const order = await Order.create({
          orderNumber: generateOrderNumber(now),
          customer: customerId,
          status: ORDER_STATUS.PENDING,
          pickup: input.pickup,
          dropoff: input.dropoff,
          recipient: input.recipient,
          parcel: input.parcel,
          serviceType,
          route,
          pricing,
          quote: claimedQuote?.quoteId ?? null,
          notes: input.notes ?? null,
          payment: {
            method: (input.paymentMethod === 'online' || input.paymentMethod === 'mock_upi') ? 'online' : PAYMENT_METHOD.COD,
            status: PAYMENT_STATUS.PENDING,
            amountPaise: rupeesToPaise(pricing?.total ?? 0),
            currency: pricing?.currency || 'INR',
            paymentId: null,
            provider: (input.paymentMethod === 'online' || input.paymentMethod === 'mock_upi') ? (env.PAYMENT_PROVIDER || 'mock') : 'cod',
            providerRef: null,
            paidAt: null,
          },
          statusHistory: [creationEntry],
        });
        orderCreated = true;

        if (claimedQuote) {
          await attachQuoteToOrder(claimedQuote.quoteId, order._id).catch(() => {});
        }

        await order.populate(ORDER_POPULATE);
        emitOrderUpdated('created', order, customerId);

        // Start nearest-driver dispatch immediately. Dispatch failures must
        // never lose the already-created order; admins can retry dispatch.
        try {
          const dispatchResult = await dispatchOrder({ orderId: order._id });
          if (dispatchResult?.order) return dispatchResult.order;
        } catch (dispatchError) {
          console.error('[dispatch] initial dispatch failed:', dispatchError);
        }

        return order;
      } catch (error) {
        // A random order number collided with an existing one: retry with a new suffix.
        if (error?.code === 11000 && attempt < ORDER_NUMBER_ATTEMPTS) {
          continue;
        }
        throw error;
      }
    }

    throw new Error('Could not generate a unique order number');
  } catch (error) {
    if (claimedQuote && !orderCreated) {
      await releaseQuoteClaim(claimedQuote.quoteId).catch(() => {});
    }
    throw error;
  }
}

export async function listOrders({ user, filters }) {
  const filter = {};

  // Role + ownership scoping: customers see their own orders, drivers see
  // orders assigned to them, admins see everything.
  if (user.role === ROLES.CUSTOMER) {
    filter.customer = user._id;
  } else if (user.role === ROLES.DRIVER) {
    filter.driver = user._id;
  }

  if (filters.status) {
    filter.status = filters.status;
  }

  const skip = (filters.page - 1) * filters.limit;

  const [orders, total] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(filters.limit)
      .populate(ORDER_POPULATE),
    Order.countDocuments(filter),
  ]);

  return {
    orders,
    meta: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.ceil(total / filters.limit),
    },
  };
}

function assertCanViewOrder(order, user) {
  if (user.role === ROLES.ADMIN) return;
  if (user.role === ROLES.CUSTOMER && sameId(order.customer, user._id)) return;
  if (user.role === ROLES.DRIVER && sameId(order.driver, user._id)) return;

  throw ApiError.forbidden('ORDER_ACCESS_DENIED', 'You do not have access to this order');
}

export async function getOrderForUser({ orderId, user }) {
  const cacheKey = orderDetailCacheKey(orderId);
  const cached = await getJson(cacheKey);

  // Authorization always runs, even on a cache hit, because the cached
  // payload is shared between the customer, assigned driver, and admins.
  if (cached) {
    assertCanViewOrder(cached, user);
    return cached;
  }

  const order = await Order.findById(orderId).populate(ORDER_POPULATE);

  if (!order) {
    throw ApiError.notFound('ORDER_NOT_FOUND', 'Order not found');
  }

  assertCanViewOrder(order, user);

  const payload = order.toJSON();
  await setJson(cacheKey, payload, env.ORDER_CACHE_TTL_SECONDS);
  return payload;
}

export async function assignDriver({ actor, orderId, driverId }) {
  const [order, driver] = await Promise.all([
    findOrderOrThrow(orderId),
    User.findById(driverId),
  ]);

  if (!driver) {
    throw ApiError.notFound('DRIVER_NOT_FOUND', 'Driver not found');
  }

  if (driver.role !== ROLES.DRIVER) {
    throw ApiError.badRequest('INVALID_DRIVER', 'The selected user is not a driver');
  }

  const driverProfile = await DriverProfile.findOne({ user: driver._id });
  if (!driverProfile || driverProfile.approvalStatus !== DRIVER_APPROVAL_STATUS.APPROVED) {
    throw ApiError.conflict(
      'DRIVER_NOT_APPROVED',
      'Driver must have an approved profile before being assigned an order',
    );
  }
  if (driverProfile.vehicleType !== order.serviceType) {
    throw ApiError.badRequest(
      'DRIVER_VEHICLE_MISMATCH',
      `Driver vehicle type "${driverProfile.vehicleType || 'unknown'}" cannot handle a "${order.serviceType}" order`,
    );
  }
  if (driverProfile.activeOrder) {
    throw ApiError.conflict('DRIVER_BUSY', 'Driver already has an active delivery');
  }

  assertTransitionAllowed(order, ORDER_STATUS.ASSIGNED);
  assertRoleAllowed(order, ORDER_STATUS.ASSIGNED, actor.role);

  const now = new Date();

  // Conditional update: only succeeds while the order is still unassigned and
  // in a dispatchable state, so two admins cannot both win.
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, status: { $in: [ORDER_STATUS.PENDING, ORDER_STATUS.NO_DRIVER_FOUND] }, driver: null },
    {
      $set: {
        driver: driver._id,
        status: ORDER_STATUS.ASSIGNED,
        assignedAt: now,
        'dispatch.status': DISPATCH_STATUS.ASSIGNED,
        'dispatch.nextAttemptAt': null,
      },
      $push: {
        statusHistory: {
          status: ORDER_STATUS.ASSIGNED,
          changedBy: actor._id,
          changedAt: now,
          note: `Assigned to ${driver.name}`,
        },
      },
    },
    { returnDocument: 'after', runValidators: true },
  ).populate(ORDER_POPULATE);

  if (!updated) {
    throw concurrentChangeError(order.status, ORDER_STATUS.ASSIGNED);
  }

  await cancelPendingOffersForOrder({
    orderId: updated._id,
    reason: 'Order assigned to another driver',
    now,
  }).catch((error) => console.error('[dispatch] failed to cancel offers:', error));

  // Issue pickup OTP (server-generated; customer sees it via app/SMS mock).
  try {
    ensureOtpIssued(updated, 'pickup', { regenerate: true });
    await Order.updateOne({ _id: updated._id }, {
      $set: {
        'otp.pickup.nonce': updated.otp.pickup.nonce,
        'otp.pickup.attemptCount': 0,
        'otp.pickup.lockedAt': null,
        'otp.pickup.verifiedAt': null,
        'otp.pickup.createdAt': updated.otp.pickup.createdAt,
      },
    });
    await sendOtpSms({ order: updated, purpose: 'pickup' });
  } catch (error) {
    console.error('[otp] failed to issue pickup OTP:', error);
  }

  await deleteKey(orderDetailCacheKey(updated._id));
  emitOrderUpdated('assigned', updated, actor._id);
  return updated;
}

async function assertGeofenceForStatus({ order, toStatus, actor, adminOverrideReason }) {
  const isAdminOverride =
    actor.role === ROLES.ADMIN &&
    typeof adminOverrideReason === 'string' &&
    adminOverrideReason.trim().length >= 3;
  if (isAdminOverride) return { overridden: true };

  const target =
    toStatus === ORDER_STATUS.PICKED_UP
      ? order.pickup
      : toStatus === ORDER_STATUS.DELIVERED
        ? order.dropoff
        : null;
  if (!target || target.lat == null || target.lng == null) return { skipped: true };

  const driverId = order.driver?._id ?? order.driver;
  if (!driverId) throw ApiError.conflict('ORDER_NO_DRIVER', 'Order has no assigned driver');

  let latest = await DriverLocation.findOne({ driver: driverId }).lean();
  if (!latest) {
    const { LocationPing } = await import('../models/locationPing.model.js');
    const ping = await LocationPing.findOne({ driver: driverId, order: order._id }).sort({ recordedAt: -1, _id: -1 }).lean();
    if (ping) latest = { ...ping, updatedAt: ping.recordedAt };
  }

  if (!latest?.location?.coordinates) {
    throw new ApiError(422, 'GEOFENCE_VIOLATION', 'Driver location is required before this status update', { reason: 'missing_location' });
  }

  const updatedAt = new Date(latest.updatedAt || latest.recordedAt || 0);
  const ageSeconds = (Date.now() - updatedAt.getTime()) / 1000;
  if (Number.isNaN(updatedAt.getTime()) || ageSeconds > env.DISPATCH_PRESENCE_TTL_SECONDS) {
    throw new ApiError(422, 'GEOFENCE_VIOLATION', 'Driver location is stale; share a fresh location before this status update', {
      reason: 'stale_location',
      ageSeconds: Math.round(ageSeconds),
      maxAgeSeconds: env.DISPATCH_PRESENCE_TTL_SECONDS,
    });
  }

  const [lng, lat] = latest.location.coordinates;
  const distanceMeters = Math.round(haversineMeters({ lat, lng }, { lat: target.lat, lng: target.lng }));
  if (distanceMeters > env.GEOFENCE_RADIUS_METERS) {
    const pointName = toStatus === ORDER_STATUS.PICKED_UP ? 'pickup point' : 'drop point';
    throw new ApiError(422, 'GEOFENCE_VIOLATION', `You are ${distanceMeters} m from the ${pointName}. Move within ${env.GEOFENCE_RADIUS_METERS} m to continue.`, {
      distanceMeters,
      radiusMeters: env.GEOFENCE_RADIUS_METERS,
      target: toStatus === ORDER_STATUS.PICKED_UP ? 'pickup' : 'drop',
    });
  }

  return { distanceMeters };
}

export async function updateOrderStatus({ actor, orderId, toStatus, note, otp, adminOverrideReason, cashCollected }) {
  const order = await findOrderOrThrow(orderId);

  if (actor.role === ROLES.DRIVER && !sameId(order.driver, actor._id)) {
    throw ApiError.forbidden(
      'ORDER_ACCESS_DENIED',
      'Only the assigned driver can update this order',
    );
  }

  assertTransitionAllowed(order, toStatus);
  assertRoleAllowed(order, toStatus, actor.role);

  const now = new Date();
  const overrideReason =
    typeof adminOverrideReason === 'string' && adminOverrideReason.trim().length >= 3
      ? adminOverrideReason.trim()
      : actor.role === ROLES.ADMIN && typeof note === 'string' && note.trim().length >= 3
        ? note.trim()
        : actor.role === ROLES.ADMIN
          ? 'Admin operational override'
          : '';
  const isAdminOverride = actor.role === ROLES.ADMIN && overrideReason.length >= 3;

  // Geofence gate for pickup/delivery (driver location must be near target).
  if ([ORDER_STATUS.PICKED_UP, ORDER_STATUS.DELIVERED].includes(toStatus)) {
    await assertGeofenceForStatus({ order, toStatus, actor, adminOverrideReason: overrideReason });
  }

  // Payment gate (Phase 3b): online must be paid before delivery; COD requires cashCollected.
  if (toStatus === ORDER_STATUS.DELIVERED) {
    const method = order.payment?.method || PAYMENT_METHOD.COD;
    if (method === 'online') {
      if (order.payment?.status !== PAYMENT_STATUS.PAID) {
        throw new ApiError(409, 'PAYMENT_PENDING', 'Online payment must be captured before delivery can be completed');
      }
    } else {
      // COD
      if (!isAdminOverride && cashCollected !== true) {
        throw ApiError.badRequest('CASH_COLLECTION_REQUIRED', 'Driver must confirm cash collection before completing a COD delivery');
      }
    }
  }

  // OTP gate (hard): wrong code never changes status.
  let otpPurpose = null;
  if ([ORDER_STATUS.PICKED_UP, ORDER_STATUS.DELIVERED].includes(toStatus)) {
    otpPurpose = purposeForStatus(toStatus);
    if (!isAdminOverride) {
      await assertAndConsumeOtpForTransition({ order, toStatus, otp });
    }
  }

  const setFields = { status: toStatus };
  const timestampField = TIMESTAMP_FIELD_BY_STATUS[toStatus];
  if (timestampField) {
    setFields[timestampField] = now;
  }
  if (otpPurpose && !isAdminOverride) {
    Object.assign(setFields, otpVerifiedSet(otpPurpose, now));
  }
  if (otpPurpose && isAdminOverride) {
    // Admin reason-logged override: mark verified/unlocked as part of same transition.
    setFields[`otp.${otpPurpose}.verifiedAt`] = now;
    setFields[`otp.${otpPurpose}.lockedAt`] = null;
    setFields[`otp.${otpPurpose}.attemptCount`] = 0;
  }
  if (toStatus === ORDER_STATUS.DELIVERED && (order.payment?.method || PAYMENT_METHOD.COD) !== 'online') {
    setFields['payment.status'] = PAYMENT_STATUS.PAID;
    setFields['payment.paidAt'] = now;
    setFields['payment.provider'] = 'cod';
  }

  const historyNote = isAdminOverride
    ? `[ADMIN OVERRIDE${otpPurpose ? ` OTP:${otpPurpose}` : ''}] ${String(overrideReason).trim().slice(0, 260)}${note && note.trim() !== String(overrideReason).trim() ? ` | ${note}` : ''}`
    : (note ?? null);

  // Conditional update prevents two concurrent requests from both applying
  // the same transition (e.g. double "delivered" writes).
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, status: order.status },
    {
      $set: setFields,
      $push: {
        statusHistory: {
          status: toStatus,
          changedBy: actor._id,
          changedAt: now,
          note: historyNote,
        },
      },
    },
    { returnDocument: 'after', runValidators: true },
  ).populate(ORDER_POPULATE);

  if (!updated) {
    throw concurrentChangeError(order.status, toStatus);
  }

  if (toStatus === ORDER_STATUS.PICKED_UP) {
    try {
      ensureOtpIssued(updated, 'delivery', { regenerate: true });
      await Order.updateOne(
        { _id: updated._id },
        {
          $set: {
            'otp.delivery.nonce': updated.otp.delivery.nonce,
            'otp.delivery.attemptCount': 0,
            'otp.delivery.lockedAt': null,
            'otp.delivery.verifiedAt': null,
            'otp.delivery.createdAt': updated.otp.delivery.createdAt,
          },
        },
      );
      await sendOtpSms({ order: updated, purpose: 'delivery' });
    } catch (error) {
      console.error('[otp] failed to issue delivery OTP:', error);
    }
  }

  if (toStatus === ORDER_STATUS.DELIVERED) {
    await releaseDriverOrderLock({
      driverId: updated.driver?._id ?? updated.driver,
      orderId: updated._id,
    }).catch((error) => console.error('[dispatch] failed to release driver lock:', error));

    const driverId = updated.driver?._id ?? updated.driver;
    if (driverId) {
      const grossPaise = Number(updated.payment?.amountPaise ?? rupeesToPaise(updated.pricing?.total ?? 0));
      const commissionPaise = Math.round(grossPaise * (Number(env.COMMISSION_PERCENT ?? 20) / 100));
      const driverNetPaise = grossPaise - commissionPaise;
      const isOnline = (updated.payment?.method || PAYMENT_METHOD.COD) === 'online';

      const entries = isOnline
        ? [
            { driver: driverId, order: updated._id, type: 'earning', amountPaise: driverNetPaise, currency: updated.payment?.currency || 'INR', note: 'Delivery earning (net of commission)' },
            { driver: driverId, order: updated._id, type: 'commission', amountPaise: -commissionPaise, currency: updated.payment?.currency || 'INR', note: 'Platform commission' },
          ]
        : [
            { driver: driverId, order: updated._id, type: 'cod_commission_due', amountPaise: -commissionPaise, currency: updated.payment?.currency || 'INR', note: 'COD commission due to platform' },
          ];

      for (const entry of entries) {
<<<<<<< HEAD
        const r = await LedgerEntry.updateOne(
          { order: entry.order, type: entry.type },
          { $setOnInsert: { ...entry } },
          { upsert: true },
        ).catch((error) => { console.error('[ledger] failed to record entry:', error); return null; });
        if (r?.upsertedCount) {
          const { applyWalletDelta } = await import('./wallet.service.js');
          await applyWalletDelta({ driverId, amountPaise: entry.amountPaise, currency: entry.currency || 'INR' }).catch(() => {});
        }
=======
        await LedgerEntry.updateOne(
          { order: entry.order, type: entry.type },
          { $setOnInsert: { ...entry } },
          { upsert: true },
        ).catch((error) => console.error('[ledger] failed to record entry:', error));
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
      }

      // Keep legacy earnings endpoint working.
      await Earning.updateOne(
        { order: updated._id },
        {
          $setOnInsert: {
            driver: driverId,
            order: updated._id,
            amount: updated.pricing?.total ?? 0,
            currency: updated.pricing?.currency || 'INR',
            status: 'credited',
            earnedAt: now,
          },
        },
        { upsert: true },
      ).catch((error) => console.error('[earnings] failed to record earning:', error));
    }

  }

  await deleteKey(orderDetailCacheKey(updated._id));
  emitOrderUpdated('status_updated', updated, actor._id);
  return updated;
}

export async function cancelOrder({ actor, orderId, reason }) {
  const order = await findOrderOrThrow(orderId);

  if (actor.role === ROLES.CUSTOMER && !sameId(order.customer, actor._id)) {
    throw ApiError.forbidden('ORDER_ACCESS_DENIED', 'You can only cancel your own orders');
  }

  assertTransitionAllowed(order, ORDER_STATUS.CANCELLED);
  assertRoleAllowed(order, ORDER_STATUS.CANCELLED, actor.role);

  const now = new Date();
  const feePaise = rupeesToPaise(env.CANCELLATION_FEE_RUPEES ?? 30);
  const wasAssigned = Boolean(order.driver) && order.status === ORDER_STATUS.ASSIGNED;
  const feeApplies = wasAssigned; // after assignment, before pickup (only cancellable state after assignment)
  const cancellationFeePaise = feeApplies ? feePaise : 0;

  const updated = await Order.findOneAndUpdate(
    { _id: order._id, status: order.status },
    {
      $set: {
        status: ORDER_STATUS.CANCELLED,
        cancelledAt: now,
        cancellationReason: reason ?? null,
        cancellationFeePaise,
        'dispatch.status': DISPATCH_STATUS.CANCELLED,
        'dispatch.nextAttemptAt': null,
      },
      $push: {
        statusHistory: {
          status: ORDER_STATUS.CANCELLED,
          changedBy: actor._id,
          changedAt: now,
          note: reason ? `Cancelled: ${reason}${cancellationFeePaise ? ` (fee ${cancellationFeePaise} paise)` : ''}` : (cancellationFeePaise ? `Order cancelled (fee ${cancellationFeePaise} paise)` : 'Order cancelled'),
        },
      },
    },
    { returnDocument: 'after', runValidators: true },
  ).populate(ORDER_POPULATE);

  if (!updated) {
    throw concurrentChangeError(order.status, ORDER_STATUS.CANCELLED);
  }

  // Financial side effects
  const method = updated.payment?.method || PAYMENT_METHOD.COD;
  const amountPaise = Number(updated.payment?.amountPaise ?? rupeesToPaise(updated.pricing?.total ?? 0));

  if (method === 'online' && updated.payment?.status === PAYMENT_STATUS.PAID) {
    const refundPaise = Math.max(0, amountPaise - cancellationFeePaise);
    if (refundPaise > 0) {
      try {
        const { createRefund } = await import('./payment.service.js');
        await createRefund({ actor: { role: ROLES.ADMIN, _id: actor._id }, orderId: String(updated._id), amountPaise: refundPaise, reason: reason || 'Order cancelled' });
      } catch (error) {
        console.error('[payment] auto-refund failed:', error);
      }
<<<<<<< HEAD
    } else if (cancellationFeePaise > 0) {
      // Fee consumes full amount: no customer refund, but record as partially refunded (fee retained).
      try {
        const { Payment } = await import('../models/payment.model.js');
        const { syncOrderPaymentSummary } = await import('./payment.service.js');
        const payment = updated.payment?.paymentId ? await Payment.findById(updated.payment.paymentId) : await Payment.findOne({ order: updated._id, method: 'online' }).sort({ createdAt: -1 });
        if (payment && (payment.status === 'paid' || payment.status === 'partially_refunded')) {
          payment.status = 'partially_refunded';
          payment.refundedPaise = payment.refundedPaise || 0;
          await payment.save();
          const freshOrder = await Order.findById(updated._id);
          if (freshOrder) await syncOrderPaymentSummary(freshOrder, payment);
        }
      } catch (error) {
        console.error('[payment] failed to mark fee-only cancellation refund:', error);
      }
=======
    } else {
      // fee consumes full amount; mark as partially_refunded/refunded with 0 refund not possible via helper
      // keep as paid but record fee; minimal handling
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
    }
  }

  if (method !== 'online' && feeApplies) {
    await OutstandingDue.updateOne(
      { order: updated._id },
      { $setOnInsert: { customer: updated.customer?._id ?? updated.customer, order: updated._id, amountPaise: cancellationFeePaise, currency: updated.payment?.currency || 'INR', reason: 'Cancellation fee', status: 'pending' } },
      { upsert: true },
    ).catch((error) => console.error('[payment] failed to record outstanding due:', error));
  }

  if (feeApplies && updated.driver) {
    const driverId = updated.driver?._id ?? updated.driver;
    const driverShare = Math.round(cancellationFeePaise * 0.8);
    const platformShare = cancellationFeePaise - driverShare;
<<<<<<< HEAD
    const compRes = await LedgerEntry.updateOne(
      { order: updated._id, type: 'cancellation_compensation' },
      { $setOnInsert: { driver: driverId, order: updated._id, type: 'cancellation_compensation', amountPaise: driverShare, currency: updated.payment?.currency || 'INR', note: `Cancellation compensation (platform retained ${platformShare} paise)` } },
      { upsert: true },
    ).catch((error) => { console.error('[ledger] failed to record cancellation compensation:', error); return null; });
    if (compRes?.upsertedCount) {
      const { applyWalletDelta } = await import('./wallet.service.js');
      await applyWalletDelta({ driverId, amountPaise: driverShare, currency: updated.payment?.currency || 'INR' }).catch(() => {});
    }
=======
    await LedgerEntry.updateOne(
      { order: updated._id, type: 'cancellation_compensation' },
      { $setOnInsert: { driver: driverId, order: updated._id, type: 'cancellation_compensation', amountPaise: driverShare, currency: updated.payment?.currency || 'INR', note: `Cancellation compensation (platform retained ${platformShare} paise)` } },
      { upsert: true },
    ).catch((error) => console.error('[ledger] failed to record cancellation compensation:', error));
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
  }

  await cancelPendingOffersForOrder({
    orderId: updated._id,
    reason: 'Order cancelled',
    now,
  }).catch((error) => console.error('[dispatch] failed to cancel offers:', error));

  if (updated.driver) {
    await releaseDriverOrderLock({
      driverId: updated.driver._id ?? updated.driver,
      orderId: updated._id,
    }).catch((error) => console.error('[dispatch] failed to release driver lock:', error));
  }

  await deleteKey(orderDetailCacheKey(updated._id));
  const fresh = await Order.findById(updated._id).populate(ORDER_POPULATE);
  const result = fresh || updated;
  emitOrderUpdated('cancelled', result, actor._id);
  return result;
}
