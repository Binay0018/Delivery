import { env } from '../config/env.js';
import { TRACKABLE_ORDER_STATUSES } from '../constants/orderStatus.js';
import { ROLES } from '../constants/roles.js';
import { ORDER_EVENT_NAMES, orderEvents } from '../events/orderEvents.js';
import { DriverLocation } from '../models/driverLocation.model.js';
import { DriverProfile } from '../models/driverProfile.model.js';
import { LocationPing } from '../models/locationPing.model.js';
import { Order } from '../models/order.model.js';
import { ApiError } from '../utils/ApiError.js';
import { idOf, sameId } from '../utils/ids.js';
import { deleteKey, getJson, setJson } from './cache.service.js';
import { getOrderForUser } from './order.service.js';

const latestLocationCacheKey = (orderId) => `order:latest-location:${idOf(orderId)}`;

function toIso(value) {
  return new Date(value).toISOString();
}

function serializeLocationPing(doc) {
  const [lng, lat] = doc.location.coordinates;

  return {
    id: doc._id.toString(),
    orderId: idOf(doc.order),
    driverId: idOf(doc.driver),
    lat,
    lng,
    accuracyMeters: doc.accuracyMeters ?? null,
    heading: doc.heading ?? null,
    speedKph: doc.speedKph ?? null,
    recordedAt: toIso(doc.recordedAt),
  };
}

function serializeDriverLocation(doc) {
  const [lng, lat] = doc.location.coordinates;
  const serialized = {
    driverId: idOf(doc.driver),
    orderId: idOf(doc.order),
    lat,
    lng,
    accuracyMeters: doc.accuracyMeters ?? null,
    heading: doc.heading ?? null,
    speedKph: doc.speedKph ?? null,
    updatedAt: toIso(doc.updatedAt),
  };

  // Present only after populate() in the admin live-map query.
  if (doc.driver?.name) {
    serialized.driver = {
      id: doc.driver._id.toString(),
      name: doc.driver.name,
      email: doc.driver.email,
      role: doc.driver.role,
    };
  }

  if (doc.order?.orderNumber) {
    serialized.order = {
      id: doc.order._id.toString(),
      orderNumber: doc.order.orderNumber,
      status: doc.order.status,
    };
  }

  return serialized;
}

/**
 * Record a driver's GPS reading for an order.
 *
 * Used by BOTH REST (POST /orders/:id/location) and Socket.IO
 * (`location:update`), so persistence, authorization, and broadcast stay in
 * one place.
 */
export async function recordDriverLocation({ actor, orderId, input }) {
  if (actor.role !== ROLES.DRIVER) {
    throw ApiError.forbidden('FORBIDDEN', 'Only drivers can share location updates');
  }

  const order = await Order.findById(orderId);

  if (!order) {
    throw ApiError.notFound('ORDER_NOT_FOUND', 'Order not found');
  }

  if (!sameId(order.driver, actor._id)) {
    throw ApiError.forbidden(
      'ORDER_ACCESS_DENIED',
      'Only the assigned driver can share location for this order',
    );
  }

  if (!TRACKABLE_ORDER_STATUSES.includes(order.status)) {
    throw ApiError.conflict(
      'ORDER_NOT_TRACKABLE',
      'Location updates are only allowed while the order is assigned, picked up, or in transit',
      { status: order.status },
    );
  }

  const recordedAt = new Date();
  const location = {
    type: 'Point',
    coordinates: [input.lng, input.lat],
  };
  const optionalFields = {
    accuracyMeters: input.accuracyMeters ?? null,
    heading: input.heading ?? null,
    speedKph: input.speedKph ?? null,
  };

  const ping = await LocationPing.create({
    driver: actor._id,
    order: order._id,
    location,
    ...optionalFields,
    recordedAt,
  });

  // Snapshot for the admin live map: one upserted document per driver.
  await DriverLocation.findOneAndUpdate(
    { driver: actor._id },
    {
      $set: {
        order: order._id,
        location,
        ...optionalFields,
      },
    },
    { upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );

  // Keep dispatch profile location fresh ($nearSphere uses DriverProfile.location).
  await DriverProfile.updateOne(
    { user: actor._id },
    {
      $set: {
        location,
        locationUpdatedAt: recordedAt,
        accuracyMeters: optionalFields.accuracyMeters,
      },
    },
  );

  const serialized = serializeLocationPing(ping);

  // Cache-aside invalidation: the next read sees this ping immediately.
  await deleteKey(latestLocationCacheKey(order._id));

  orderEvents.emit(ORDER_EVENT_NAMES.LOCATION, {
    orderId: order._id.toString(),
    customerId: order.customer.toString(),
    driverId: actor._id.toString(),
    location: serialized,
  });

  return serialized;
}

export async function getLatestLocationForOrder({ orderId, user }) {
  // Reuses the Day 2 access rules: owner customer, assigned driver, or admin.
  await getOrderForUser({ orderId, user });

  const cacheKey = latestLocationCacheKey(orderId);
  const cached = await getJson(cacheKey);
  if (cached) return cached;

  const ping = await LocationPing.findOne({ order: orderId }).sort({
    recordedAt: -1,
    _id: -1,
  });

  if (!ping) {
    throw ApiError.notFound(
      'LOCATION_NOT_AVAILABLE',
      'No location has been shared for this order yet',
    );
  }

  const serialized = serializeLocationPing(ping);
  await setJson(cacheKey, serialized, env.LOCATION_CACHE_TTL_SECONDS);
  return serialized;
}

export async function listLocationHistory({ orderId, user, limit }) {
  await getOrderForUser({ orderId, user });

  const pings = await LocationPing.find({ order: orderId })
    .sort({ recordedAt: -1, _id: -1 })
    .limit(limit);

  return {
    locations: pings.map(serializeLocationPing),
    meta: {
      limit,
      count: pings.length,
    },
  };
}

export async function listDriverLocations({ limit }) {
  const docs = await DriverLocation.find({})
    .sort({ updatedAt: -1, _id: -1 })
    .limit(limit)
    .populate([
      { path: 'driver', select: 'name email role' },
      { path: 'order', select: 'orderNumber status' },
    ]);

  return {
    locations: docs.map(serializeDriverLocation),
    meta: {
      limit,
      count: docs.length,
    },
  };
}
