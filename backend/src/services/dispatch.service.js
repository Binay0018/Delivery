import { env } from '../config/env.js';
import {
  ACTIVE_DELIVERY_STATUSES,
  DISPATCH_STATUS,
  DRIVER_APPROVAL_STATUS,
  OFFER_STATUS,
} from '../constants/driver.js';
import { ORDER_EVENT_NAMES, OFFER_EVENT_NAMES, orderEvents } from '../events/orderEvents.js';
import { ORDER_STATUS } from '../constants/orderStatus.js';
import { ROLES } from '../constants/roles.js';
import { DriverOffer } from '../models/driverOffer.model.js';
import { DriverProfile } from '../models/driverProfile.model.js';
import { Order } from '../models/order.model.js';
import { ApiError } from '../utils/ApiError.js';
import { haversineMeters } from '../utils/geo.js';
import { idOf } from '../utils/ids.js';
import { deleteKey } from './cache.service.js';
import { ensureOtpIssued, sendOtpSms } from './otp.service.js';

export const ORDER_POPULATE = [
  { path: 'customer', select: 'name email role' },
  { path: 'driver', select: 'name email role' },
];

const OFFER_ORDER_SELECT =
  'orderNumber status pickup dropoff parcel pricing serviceType route dispatch acceptedOffer createdAt updatedAt';

export const OFFER_POPULATE = [
  { path: 'order', select: OFFER_ORDER_SELECT },
];

const orderDetailCacheKey = (orderId) => `order:detail:${idOf(orderId)}`;

function emitOrderUpdated(action, order, actorId) {
  orderEvents.emit(ORDER_EVENT_NAMES.UPDATED, {
    action,
    order,
    actorId: idOf(actorId),
  });
}

function emitOfferUpdated(action, offer) {
  orderEvents.emit(OFFER_EVENT_NAMES.UPDATED, {
    action,
    offer: offer.toJSON ? offer.toJSON() : offer,
  });
}

async function populateOffer(offerOrId) {
  if (offerOrId?.populate) {
    return offerOrId.populate(OFFER_POPULATE);
  }
  return DriverOffer.findById(offerOrId).populate(OFFER_POPULATE);
}

function pendingOfferConflict() {
  return ApiError.conflict(
    'OFFER_NO_LONGER_AVAILABLE',
    'This delivery offer is no longer available',
  );
}

const DEFAULT_RADIUS_STEPS_KM = [3, 5, 8];

async function findNearbyDrivers({ order, now, limit, radiusKm, presenceTtlSeconds, excludeDriverIds }) {
  const presenceCutoff = new Date(now.getTime() - presenceTtlSeconds * 1000);
  const radii = Array.isArray(radiusKm)
    ? radiusKm
    : radiusKm && radiusKm < 8
      ? [radiusKm]
      : DEFAULT_RADIUS_STEPS_KM;

  for (const radius of radii) {
    const criteria = {
      approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED,
      isOnline: true,
      vehicleType: order.serviceType,
      activeOrder: null,
      locationUpdatedAt: { $gte: presenceCutoff },
      location: {
        $nearSphere: {
          $geometry: {
            type: 'Point',
            coordinates: [order.pickup.lng, order.pickup.lat],
          },
          $maxDistance: Math.round(radius * 1000),
        },
      },
    };

    if (excludeDriverIds.length > 0) {
      criteria.user = { $nin: excludeDriverIds };
    }

    // Fetch a few extra candidates so drivers with a manually assigned active
    // order can be filtered out while still filling the wave.
    const fetchLimit = Math.min(Math.max(limit * 3, limit), 60);
    const candidates = await DriverProfile.find(criteria).limit(fetchLimit).lean();
    if (candidates.length === 0) continue;

    const candidateUserIds = candidates.map((candidate) => candidate.user);
    const busyDrivers = await Order.distinct('driver', {
      driver: { $in: candidateUserIds },
      status: { $in: ACTIVE_DELIVERY_STATUSES },
    });
    const busySet = new Set(busyDrivers.filter(Boolean).map((id) => idOf(id)));

    const available = candidates
      .filter((candidate) => !busySet.has(idOf(candidate.user)))
      .slice(0, limit)
      .map((candidate) => {
        const [lng, lat] = candidate.location.coordinates;
        return {
          driver: candidate.user,
          distanceMeters: Math.round(
            haversineMeters(
              { lat, lng },
              { lat: order.pickup.lat, lng: order.pickup.lng },
            ),
          ),
        };
      })
      .sort((a, b) => a.distanceMeters - b.distanceMeters);

    if (available.length > 0) return available;
  }

  return [];
}

/**
 * Sends the next wave of offers for a pending order to the nearest eligible
 * online drivers not already offered this order. Safe to call concurrently:
 * unique (order, driver) indexes plus a pending-offer check prevent duplicates.
 */
export async function dispatchOrder({
  orderId,
  now = new Date(),
  timeoutSeconds = env.DISPATCH_OFFER_TIMEOUT_SECONDS,
  limit = env.DISPATCH_OFFER_LIMIT,
  radiusKm = env.DISPATCH_RADIUS_KM,
  presenceTtlSeconds = env.DISPATCH_PRESENCE_TTL_SECONDS,
}) {
  const order = await Order.findById(orderId);
  if (!order) {
    throw ApiError.notFound('ORDER_NOT_FOUND', 'Order not found');
  }

  if (order.status !== ORDER_STATUS.PENDING || order.driver) {
    throw ApiError.conflict(
      'ORDER_NOT_DISPATCHABLE',
      'Only pending unassigned orders can be dispatched',
      { status: order.status },
    );
  }

  const attempt = order.dispatch?.attempt || 1;

  const pendingOffers = await DriverOffer.find({
    order: order._id,
    attempt,
    status: OFFER_STATUS.PENDING,
    expiresAt: { $gt: now },
  }).populate(OFFER_POPULATE);

  if (pendingOffers.length > 0) {
    return {
      order: await Order.findById(order._id).populate(ORDER_POPULATE),
      offers: pendingOffers,
      createdCount: 0,
    };
  }

  const previouslyOffered = await DriverOffer.distinct('driver', { order: order._id, attempt });
  const candidates = await findNearbyDrivers({
    order,
    now,
    limit,
    radiusKm,
    presenceTtlSeconds,
    excludeDriverIds: previouslyOffered,
  });

  if (candidates.length === 0) {
    // Another concurrent dispatch call may have just created offers for this
    // attempt; never exhaust an order that still has live offers.
    const liveOffers = await DriverOffer.exists({
      order: order._id,
      attempt,
      status: OFFER_STATUS.PENDING,
      expiresAt: { $gt: now },
    });
    if (liveOffers) {
      return {
        order: await Order.findById(order._id).populate(ORDER_POPULATE),
        offers: [],
        createdCount: 0,
      };
    }

    const exhausted = await Order.findOneAndUpdate(
      { _id: order._id, status: ORDER_STATUS.PENDING, driver: null },
      {
        $set: {
          status: ORDER_STATUS.NO_DRIVER_FOUND,
          'dispatch.status': DISPATCH_STATUS.EXHAUSTED,
          'dispatch.exhaustedAt': now,
          'dispatch.nextAttemptAt': null,
        },
        $push: {
          statusHistory: {
            status: ORDER_STATUS.NO_DRIVER_FOUND,
            changedBy: order.customer,
            changedAt: now,
            note: 'No driver was available nearby',
          },
        },
      },
      { returnDocument: 'after', runValidators: true },
    ).populate(ORDER_POPULATE);

    await deleteKey(orderDetailCacheKey(order._id));
    if (exhausted) {
      emitOrderUpdated('no_driver_found', exhausted, order.customer);
    }
    return {
      order: exhausted ?? (await Order.findById(order._id).populate(ORDER_POPULATE)),
      offers: [],
      createdCount: 0,
    };
  }

  const wave = (order.dispatch?.wave || 0) + 1;
  const expiresAt = new Date(now.getTime() + timeoutSeconds * 1000);
  const createdOffers = [];

  for (const candidate of candidates) {
    try {
      const offer = await DriverOffer.create({
        order: order._id,
        driver: candidate.driver,
        distanceMeters: candidate.distanceMeters,
        attempt,
        wave,
        expiresAt,
        status: OFFER_STATUS.PENDING,
      });
      createdOffers.push(offer);
    } catch (error) {
      if (error?.code !== 11000) throw error;
    }
  }

  if (createdOffers.length === 0) {
    const existing = await DriverOffer.find({
      order: order._id,
      status: OFFER_STATUS.PENDING,
    }).populate(OFFER_POPULATE);

    return {
      order: await Order.findById(order._id).populate(ORDER_POPULATE),
      offers: existing,
      createdCount: 0,
    };
  }

  const updatedOrder = await Order.findOneAndUpdate(
    { _id: order._id, status: ORDER_STATUS.PENDING, driver: null },
    {
      $set: {
        'dispatch.status': DISPATCH_STATUS.SEARCHING,
        'dispatch.wave': wave,
        'dispatch.lastDispatchedAt': now,
        'dispatch.nextAttemptAt': expiresAt,
        'dispatch.exhaustedAt': null,
      },
    },
    { returnDocument: 'after', runValidators: true },
  ).populate(ORDER_POPULATE);

  await deleteKey(orderDetailCacheKey(order._id));

  const populatedOffers = [];
  for (const created of createdOffers) {
    const populated = await populateOffer(created);
    populatedOffers.push(populated);
    emitOfferUpdated('created', populated);
  }

  return {
    order: updatedOrder ?? order,
    offers: populatedOffers,
    createdCount: populatedOffers.length,
  };
}

async function maybeDispatchNextWave(orderId, now = new Date()) {
  const order = await Order.findById(orderId).select('status driver dispatch');
  if (!order || order.status !== ORDER_STATUS.PENDING || order.driver) return null;

  const pendingCount = await DriverOffer.countDocuments({
    order: order._id,
    status: OFFER_STATUS.PENDING,
    expiresAt: { $gt: now },
  });
  if (pendingCount > 0) return null;

  try {
    return await dispatchOrder({ orderId: order._id, now });
  } catch (error) {
    if (error?.code !== 'ORDER_NOT_DISPATCHABLE') {
      console.error(`[dispatch] next wave failed for order ${idOf(order._id)}:`, error);
    }
    return null;
  }
}

export async function listDriverOffers({ actor, filters }) {
  if (actor.role !== ROLES.DRIVER) {
    throw ApiError.forbidden('FORBIDDEN', 'Only drivers can view delivery offers');
  }

  const now = new Date();
  const query = { driver: actor._id };

  if (filters.status) {
    query.status = filters.status;
  }
  if (filters.status === OFFER_STATUS.PENDING) {
    query.expiresAt = { $gt: now };
  }

  const offers = await DriverOffer.find(query)
    .sort(
      filters.status === OFFER_STATUS.PENDING
        ? { expiresAt: 1, createdAt: 1 }
        : { createdAt: -1 },
    )
    .limit(filters.limit)
    .populate(OFFER_POPULATE);

  return offers;
}

async function expireOfferAtomically(offer, now) {
  const expired = await DriverOffer.findOneAndUpdate(
    { _id: offer._id, status: OFFER_STATUS.PENDING, expiresAt: { $lte: now } },
    {
      $set: {
        status: OFFER_STATUS.EXPIRED,
        respondedAt: now,
        declineReason: 'Offer timed out',
      },
    },
    { returnDocument: 'after', runValidators: true },
  ).populate(OFFER_POPULATE);

  if (expired) emitOfferUpdated('expired', expired);
  return expired;
}

/**
 * Atomically accepts one pending, unexpired offer by its owning driver.
 *
 * Without multi-document transactions (local MongoDB is standalone), safety
 * comes from conditional atomic updates:
 *  1. claim the offer pending -> accepted
 *  2. claim the driver slot (activeOrder: null -> order)
 *  3. claim the order (pending & unassigned -> assigned)
 * Any loser rolls back the previous claims so concurrent accepts leave exactly
 * one winner and no stuck driver slot.
 */
export async function acceptOffer({ actor, offerId, now = new Date() }) {
  if (actor.role !== ROLES.DRIVER) {
    throw ApiError.forbidden('FORBIDDEN', 'Only drivers can accept delivery offers');
  }

  const claimed = await DriverOffer.findOneAndUpdate(
    {
      _id: offerId,
      driver: actor._id,
      status: OFFER_STATUS.PENDING,
      expiresAt: { $gt: now },
    },
    {
      $set: {
        status: OFFER_STATUS.ACCEPTED,
        respondedAt: now,
      },
    },
    { returnDocument: 'after', runValidators: true },
  );

  if (!claimed) {
    const existing = await DriverOffer.findOne({ _id: offerId, driver: actor._id });
    if (!existing) {
      throw ApiError.notFound('OFFER_NOT_FOUND', 'Delivery offer not found');
    }

    if (existing.status === OFFER_STATUS.PENDING && existing.expiresAt <= now) {
      const expired = await expireOfferAtomically(existing, now);
      if (expired) await maybeDispatchNextWave(existing.order, now);
      throw ApiError.conflict('OFFER_EXPIRED', 'This delivery offer has expired');
    }

    throw ApiError.conflict(
      'OFFER_NO_LONGER_AVAILABLE',
      'This delivery offer is no longer available',
      { status: existing.status },
    );
  }

  const lockedProfile = await DriverProfile.findOneAndUpdate(
    {
      user: actor._id,
      approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED,
      isOnline: true,
      activeOrder: null,
    },
    { $set: { activeOrder: claimed.order } },
    { returnDocument: 'after' },
  );

  if (!lockedProfile) {
    const cancelled = await DriverOffer.findOneAndUpdate(
      { _id: claimed._id, status: OFFER_STATUS.ACCEPTED },
      {
        $set: {
          status: OFFER_STATUS.CANCELLED,
          declineReason: 'Driver is not available',
        },
      },
      { returnDocument: 'after', runValidators: true },
    ).populate(OFFER_POPULATE);
    if (cancelled) emitOfferUpdated('cancelled', cancelled);

    const profile = await DriverProfile.findOne({ user: actor._id }).lean();
    if (!profile || profile.approvalStatus !== DRIVER_APPROVAL_STATUS.APPROVED) {
      throw ApiError.forbidden(
        'DRIVER_NOT_APPROVED',
        'Your driver profile must be approved before accepting offers',
      );
    }
    if (!profile.isOnline) {
      throw ApiError.conflict('DRIVER_OFFLINE', 'Go online before accepting delivery offers');
    }
    throw ApiError.conflict('DRIVER_BUSY', 'You already have an active delivery');
  }

  const order = await Order.findOneAndUpdate(
    { _id: claimed.order, status: ORDER_STATUS.PENDING, driver: null },
    {
      $set: {
        driver: actor._id,
        status: ORDER_STATUS.ASSIGNED,
        assignedAt: now,
        acceptedOffer: claimed._id,
        'dispatch.status': DISPATCH_STATUS.ASSIGNED,
        'dispatch.nextAttemptAt': null,
      },
      $push: {
        statusHistory: {
          status: ORDER_STATUS.ASSIGNED,
          changedBy: actor._id,
          changedAt: now,
          note: `Accepted dispatch offer by ${actor.name}`,
        },
      },
    },
    { returnDocument: 'after', runValidators: true },
  ).populate(ORDER_POPULATE);

  if (!order) {
    await DriverProfile.updateOne(
      { user: actor._id, activeOrder: claimed.order },
      { $set: { activeOrder: null } },
    );

    const cancelled = await DriverOffer.findOneAndUpdate(
      { _id: claimed._id, status: OFFER_STATUS.ACCEPTED },
      {
        $set: {
          status: OFFER_STATUS.CANCELLED,
          declineReason: 'Order was assigned to another driver',
        },
      },
      { returnDocument: 'after', runValidators: true },
    ).populate(OFFER_POPULATE);
    if (cancelled) emitOfferUpdated('cancelled', cancelled);

    throw pendingOfferConflict();
  }

  // Issue pickup OTP (server-generated; customer can view in app / mock SMS).
  try {
    ensureOtpIssued(order, 'pickup', { regenerate: true });
    await Order.updateOne(
      { _id: order._id },
      {
        $set: {
          'otp.pickup.nonce': order.otp.pickup.nonce,
          'otp.pickup.attemptCount': 0,
          'otp.pickup.lockedAt': null,
          'otp.pickup.verifiedAt': null,
          'otp.pickup.createdAt': order.otp.pickup.createdAt,
        },
      },
    );
    await sendOtpSms({ order, purpose: 'pickup' });
  } catch (error) {
    console.error('[otp] failed to issue pickup OTP on accept:', error);
  }

  // The winner's order assignment is now durable; cancel competing offers so
  // other drivers' inboxes clear immediately.
  const otherPending = await DriverOffer.find({
    order: order._id,
    status: OFFER_STATUS.PENDING,
    _id: { $ne: claimed._id },
  }).select('_id');

  for (const other of otherPending) {
    const cancelled = await DriverOffer.findOneAndUpdate(
      { _id: other._id, status: OFFER_STATUS.PENDING },
      {
        $set: {
          status: OFFER_STATUS.CANCELLED,
          respondedAt: now,
          declineReason: 'Order assigned to another driver',
        },
      },
      { returnDocument: 'after', runValidators: true },
    ).populate(OFFER_POPULATE);

    if (cancelled) emitOfferUpdated('cancelled', cancelled);
  }

  const acceptedOffer = await populateOffer(claimed._id);

  await deleteKey(orderDetailCacheKey(order._id));
  emitOrderUpdated('assigned', order, actor._id);
  if (acceptedOffer) emitOfferUpdated('accepted', acceptedOffer);

  return { offer: acceptedOffer, order };
}

export async function declineOffer({ actor, offerId, reason = null, now = new Date() }) {
  if (actor.role !== ROLES.DRIVER) {
    throw ApiError.forbidden('FORBIDDEN', 'Only drivers can decline delivery offers');
  }

  const declined = await DriverOffer.findOneAndUpdate(
    {
      _id: offerId,
      driver: actor._id,
      status: OFFER_STATUS.PENDING,
      expiresAt: { $gt: now },
    },
    {
      $set: {
        status: OFFER_STATUS.DECLINED,
        respondedAt: now,
        declineReason: reason ?? null,
      },
    },
    { returnDocument: 'after', runValidators: true },
  ).populate(OFFER_POPULATE);

  if (!declined) {
    const existing = await DriverOffer.findOne({ _id: offerId, driver: actor._id });
    if (!existing) {
      throw ApiError.notFound('OFFER_NOT_FOUND', 'Delivery offer not found');
    }
    if (existing.status === OFFER_STATUS.PENDING && existing.expiresAt <= now) {
      const expired = await expireOfferAtomically(existing, now);
      if (expired) await maybeDispatchNextWave(existing.order, now);
      throw ApiError.conflict('OFFER_EXPIRED', 'This delivery offer has expired');
    }
    throw pendingOfferConflict();
  }

  emitOfferUpdated('declined', declined);
  await maybeDispatchNextWave(idOf(declined.order), now);

  return declined;
}

export async function cancelPendingOffersForOrder({
  orderId,
  reason = 'Order no longer available',
  now = new Date(),
}) {
  const pending = await DriverOffer.find({
    order: orderId,
    status: OFFER_STATUS.PENDING,
  }).select('_id');

  let cancelledCount = 0;
  for (const offer of pending) {
    const cancelled = await DriverOffer.findOneAndUpdate(
      { _id: offer._id, status: OFFER_STATUS.PENDING },
      {
        $set: {
          status: OFFER_STATUS.CANCELLED,
          respondedAt: now,
          declineReason: reason,
        },
      },
      { returnDocument: 'after', runValidators: true },
    ).populate(OFFER_POPULATE);

    if (cancelled) {
      cancelledCount += 1;
      emitOfferUpdated('cancelled', cancelled);
    }
  }

  return cancelledCount;
}

export async function releaseDriverOrderLock({ driverId, orderId }) {
  if (!driverId || !orderId) return;
  await DriverProfile.updateOne(
    { user: driverId, activeOrder: orderId },
    { $set: { activeOrder: null } },
  );
}

/**
 * Expires every pending offer whose deadline has passed, then sends the next
 * nearest-driver wave for any still-pending order with no remaining offers.
 */
export async function retryOrderDispatch({ actor, orderId, now = new Date() }) {
  const order = await Order.findById(orderId).populate(ORDER_POPULATE);
  if (!order) throw ApiError.notFound('ORDER_NOT_FOUND', 'Order not found');

  const isAdmin = actor?.role === ROLES.ADMIN;
  const isOwner = actor?.role === ROLES.CUSTOMER && idOf(order.customer) === idOf(actor._id ?? actor.id);
  if (!isAdmin && !isOwner) {
    throw ApiError.forbidden('ORDER_ACCESS_DENIED', 'You can only retry dispatch for your own order');
  }

  if (order.status !== ORDER_STATUS.NO_DRIVER_FOUND) {
    throw ApiError.conflict(
      'ORDER_NOT_RETRYABLE',
      'Only orders with no driver found can be retried',
      { status: order.status },
    );
  }

  // Keep all offers for audit/history; increment attempt so exclusion is scoped
  // to the current attempt only.
  const nextAttempt = (order.dispatch?.attempt || 1) + 1;

  const updated = await Order.findOneAndUpdate(
    { _id: order._id, status: ORDER_STATUS.NO_DRIVER_FOUND, driver: null },
    {
      $set: {
        status: ORDER_STATUS.PENDING,
        'dispatch.status': DISPATCH_STATUS.SEARCHING,
        'dispatch.attempt': nextAttempt,
        'dispatch.nextAttemptAt': null,
        'dispatch.exhaustedAt': null,
        'dispatch.wave': 0,
      },
      $push: {
        statusHistory: {
          status: ORDER_STATUS.PENDING,
          changedBy: actor._id ?? actor.id,
          changedAt: now,
          note: `Dispatch retry requested (attempt ${nextAttempt})`,
        },
      },
    },
    { returnDocument: 'after', runValidators: true },
  ).populate(ORDER_POPULATE);

  if (!updated) {
    throw ApiError.conflict('ORDER_NOT_RETRYABLE', 'The order changed before retry could be applied');
  }

  await deleteKey(orderDetailCacheKey(order._id));
  emitOrderUpdated('dispatch_retried', updated, actor._id ?? actor.id);

  return dispatchOrder({ orderId: order._id, now });
}

export async function cancelPendingOffersForDriver({ driverId, reason = 'Driver went offline', now = new Date() }) {
  const pending = await DriverOffer.find({
    driver: driverId,
    status: OFFER_STATUS.PENDING,
  }).select('_id order');

  const affectedOrderIds = new Set();
  for (const offer of pending) {
    const cancelled = await DriverOffer.findOneAndUpdate(
      { _id: offer._id, status: OFFER_STATUS.PENDING },
      { $set: { status: OFFER_STATUS.CANCELLED, respondedAt: now, declineReason: reason } },
      { returnDocument: 'after', runValidators: true },
    ).populate(OFFER_POPULATE);
    if (cancelled) {
      emitOfferUpdated('cancelled', cancelled);
      affectedOrderIds.add(idOf(cancelled.order));
    }
  }

  for (const orderId of affectedOrderIds) {
    await maybeDispatchNextWave(orderId, now);
  }

  return { cancelledCount: affectedOrderIds.size };
}

export async function sweepExpiredOffers({ now = new Date(), limit = 200 } = {}) {
  const dueOffers = await DriverOffer.find({
    status: OFFER_STATUS.PENDING,
    expiresAt: { $lte: now },
  })
    .sort({ expiresAt: 1 })
    .limit(limit)
    .select('_id');

  const orderIds = new Set();
  let expiredCount = 0;

  for (const due of dueOffers) {
    const expired = await DriverOffer.findOneAndUpdate(
      { _id: due._id, status: OFFER_STATUS.PENDING, expiresAt: { $lte: now } },
      {
        $set: {
          status: OFFER_STATUS.EXPIRED,
          respondedAt: now,
          declineReason: 'Offer timed out',
        },
      },
      { returnDocument: 'after', runValidators: true },
    ).populate(OFFER_POPULATE);

    if (expired) {
      expiredCount += 1;
      orderIds.add(idOf(expired.order));
      emitOfferUpdated('expired', expired);
    }
  }

  for (const orderId of orderIds) {
    await maybeDispatchNextWave(orderId, now);
  }

  return { expiredCount, orderIds: [...orderIds] };
}

let sweeperTimer = null;
let sweepRunning = false;

export function startDispatchScheduler() {
  if (sweeperTimer) return;

  sweeperTimer = setInterval(async () => {
    if (sweepRunning) return;
    sweepRunning = true;
    try {
      await sweepExpiredOffers();
    } catch (error) {
      console.error('[dispatch] offer timeout sweep failed:', error);
    } finally {
      sweepRunning = false;
    }
  }, env.DISPATCH_SWEEP_INTERVAL_SECONDS * 1000);

  sweeperTimer.unref?.();
}

export function stopDispatchScheduler() {
  if (sweeperTimer) {
    clearInterval(sweeperTimer);
    sweeperTimer = null;
  }
  sweepRunning = false;
}
