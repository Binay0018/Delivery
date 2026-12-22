import { createAdapter } from '@socket.io/redis-adapter';
import { Server } from 'socket.io';
import { env, isCorsOriginAllowed } from '../config/env.js';
import { ROLES } from '../constants/roles.js';
import {
  DRIVER_EVENT_NAMES,
  OFFER_EVENT_NAMES,
  ORDER_EVENT_NAMES,
  orderEvents,
} from '../events/orderEvents.js';
import { User } from '../models/user.model.js';
import { updateDriverAvailability } from '../services/driver.service.js';
import { recordDriverLocation } from '../services/location.service.js';
import { getOrderForUser } from '../services/order.service.js';
import { consumeLocationRateLimit } from '../services/rateLimit.service.js';
import { verifyAccessToken } from '../services/token.service.js';
import { ApiError } from '../utils/ApiError.js';
import { idOf } from '../utils/ids.js';
import { driverAvailabilitySchema } from '../validators/driver.validator.js';
import {
  socketLocationUpdateSchema,
  subscribeOrderSchema,
} from '../validators/location.validator.js';

const ADMINS_ROOM = 'admins';

// io -> { unsubscribe, adapterClients }
const cleanups = new WeakMap();

const userRoom = (userId) => `user:${userId}`;
const orderRoom = (orderId) => `order:${orderId}`;

function authError(code, message) {
  const error = new Error(message);
  error.data = { code, message };
  return error;
}

function extractToken(socket) {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === 'string' && authToken.trim()) {
    return authToken.trim();
  }

  const header = socket.handshake.headers?.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    return header.slice('Bearer '.length).trim();
  }

  return null;
}

/**
 * Socket handshake authentication mirrors the HTTP `authenticate` middleware:
 * verify the access JWT, then reload the user from MongoDB so deleted accounts
 * and role changes apply to sockets too.
 */
async function authenticateSocket(socket, next) {
  const token = extractToken(socket);

  if (!token) {
    return next(
      authError('UNAUTHORIZED', 'Authentication required: send an access token in the handshake'),
    );
  }

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch (error) {
    if (error?.name === 'TokenExpiredError') {
      return next(authError('ACCESS_TOKEN_EXPIRED', 'Access token has expired'));
    }
    return next(authError('INVALID_ACCESS_TOKEN', 'Access token is invalid'));
  }

  if (payload.type !== 'access' || typeof payload.sub !== 'string') {
    return next(authError('INVALID_ACCESS_TOKEN', 'Access token is invalid'));
  }

  try {
    const user = await User.findById(payload.sub);

    if (!user) {
      return next(
        authError('INVALID_ACCESS_TOKEN', 'The user belonging to this token no longer exists'),
      );
    }

    socket.user = user;
    socket.auth = {
      userId: payload.sub,
      tokenId: payload.jti ?? null,
      exp: payload.exp ?? null,
    };

    return next();
  } catch (error) {
    console.error('[socket] Authentication lookup failed:', error);
    return next(authError('INTERNAL_SERVER_ERROR', 'Authentication failed'));
  }
}

function errorPayload(error) {
  if (error instanceof ApiError) {
    return {
      code: error.code,
      message: error.message,
      ...(error.details !== undefined ? { details: error.details } : {}),
    };
  }

  if (error?.name === 'ZodError' && Array.isArray(error.issues)) {
    return {
      code: 'VALIDATION_ERROR',
      message: 'Socket event validation failed',
      details: error.issues.map((issue) => ({
        field: issue.path?.map(String).join('.') || 'payload',
        message: issue.message,
      })),
    };
  }

  return {
    code: 'INTERNAL_SERVER_ERROR',
    message: 'An unexpected error occurred',
  };
}

async function requireFreshSocketUser(socket) {
  const current = await User.findById(socket.auth?.userId || socket.user?._id);
  if (!current) {
    throw ApiError.unauthorized('UNAUTHORIZED', 'User no longer exists');
  }
  // role/status re-check
  socket.user = current;
  return current;
}

function handleSocketError(respond, error) {
  if (!(error instanceof ApiError) && error?.name !== 'ZodError') {
    console.error('[socket] Unexpected event error:', error);
  }
  respond({ ok: false, error: errorPayload(error) });
}

/**
 * Forward process-local domain events to Socket.IO rooms.
 *
 * With the Redis adapter attached, these room broadcasts reach sockets on
 * every API instance. Domain events themselves remain process-local, which is
 * what we want: exactly one instance persists notifications for a write.
 */
function forwardDomainEvents(io) {
  const onOrderUpdated = ({ action, order }) => {
    try {
      const plain = typeof order.toJSON === 'function' ? order.toJSON() : order;
      const customerId = idOf(plain.customer);
      const driverId = idOf(plain.driver);

      const rooms = new Set([orderRoom(plain.id), ADMINS_ROOM]);
      if (customerId) rooms.add(userRoom(customerId));
      if (driverId) rooms.add(userRoom(driverId));

      io.to([...rooms]).emit('order:updated', { action, order: plain });
    } catch (error) {
      console.error('[socket] Failed to broadcast order update:', error);
    }
  };

  const onOrderLocation = (event) => {
    try {
      const rooms = new Set([
        orderRoom(event.orderId),
        userRoom(event.customerId),
        ADMINS_ROOM,
      ]);
      if (event.driverId) rooms.add(userRoom(event.driverId));

      io.to([...rooms]).emit('order:location', event.location);
    } catch (error) {
      console.error('[socket] Failed to broadcast location update:', error);
    }
  };

  const onNotificationCreated = ({ notification }) => {
    try {
      const userId = idOf(notification?.user);
      if (!userId) return;
      io.to(userRoom(userId)).emit('notification:new', notification);
    } catch (error) {
      console.error('[socket] Failed to broadcast notification:', error);
    }
  };

  const onOfferUpdated = ({ action, offer }) => {
    try {
      const plain = typeof offer?.toJSON === 'function' ? offer.toJSON() : offer;
      const driverId = idOf(plain?.driver);
      const rooms = new Set([ADMINS_ROOM]);
      if (driverId) rooms.add(userRoom(driverId));

      const payload = {
        action,
        offer: plain,
        order: plain?.order,
        pickup: plain?.order?.pickup,
        drop: plain?.order?.dropoff,
        distance: plain?.distanceMeters,
        fare: plain?.order?.pricing?.total ?? null,
        expiresAt: plain?.expiresAt ?? null,
      };

      // Spec-named events
      if (action === 'created') {
        io.to([...rooms]).emit('order:offer', payload);
      }
      if (action === 'expired') {
        io.to([...rooms]).emit('order:offer:expired', payload);
      }

      // Backward-compatible events
      const eventName = action === 'created' ? 'dispatch:offer' : 'dispatch:offer:updated';
      io.to([...rooms]).emit(eventName, { action, offer: plain });
      io.to([...rooms]).emit('offer:updated', payload);
    } catch (error) {
      console.error('[socket] Failed to broadcast offer update:', error);
    }
  };

  const onDriverUpdated = ({ action, driver }) => {
    try {
      const driverId = driver?.userId || idOf(driver?.user);
      const rooms = new Set([ADMINS_ROOM]);
      if (driverId) rooms.add(userRoom(driverId));

      io.to([...rooms]).emit('driver:updated', { action, driver });
    } catch (error) {
      console.error('[socket] Failed to broadcast driver update:', error);
    }
  };

  orderEvents.on(ORDER_EVENT_NAMES.UPDATED, onOrderUpdated);
  orderEvents.on(ORDER_EVENT_NAMES.LOCATION, onOrderLocation);
  orderEvents.on(ORDER_EVENT_NAMES.NOTIFICATION_CREATED, onNotificationCreated);
  orderEvents.on(OFFER_EVENT_NAMES.UPDATED, onOfferUpdated);
  orderEvents.on(DRIVER_EVENT_NAMES.UPDATED, onDriverUpdated);

  return () => {
    orderEvents.off(ORDER_EVENT_NAMES.UPDATED, onOrderUpdated);
    orderEvents.off(ORDER_EVENT_NAMES.LOCATION, onOrderLocation);
    orderEvents.off(ORDER_EVENT_NAMES.NOTIFICATION_CREATED, onNotificationCreated);
    orderEvents.off(OFFER_EVENT_NAMES.UPDATED, onOfferUpdated);
    orderEvents.off(DRIVER_EVENT_NAMES.UPDATED, onDriverUpdated);
  };
}

async function closeRedisClient(client) {
  if (!client) return;
  try {
    if (client.isOpen) {
      await client.quit();
    } else {
      await client.destroy();
    }
  } catch {
    try {
      await client.destroy();
    } catch {
      // Ignore secondary cleanup errors during shutdown.
    }
  }
}

async function attachRedisAdapter(io, redisClient) {
  if (!redisClient) return null;

  const pubClient = redisClient.duplicate();
  const subClient = redisClient.duplicate();
  const onError = (error) => {
    console.error('[socket] Redis adapter error:', error.message);
  };
  pubClient.on('error', onError);
  subClient.on('error', onError);

  try {
    await Promise.all([pubClient.connect(), subClient.connect()]);
    io.adapter(createAdapter(pubClient, subClient));
    console.log('[socket] Redis adapter enabled');
    return { pubClient, subClient };
  } catch (error) {
    console.error(
      `[socket] Redis adapter unavailable (${error.message}); using in-memory adapter`,
    );
    await Promise.allSettled([closeRedisClient(pubClient), closeRedisClient(subClient)]);
    if (env.REDIS_REQUIRED) throw error;
    return null;
  }
}

export async function initSocketServer(httpServer, { redisClient = null } = {}) {
  const io = new Server(httpServer, {
    serveClient: false,
    cors: {
      origin(origin, callback) {
        if (isCorsOriginAllowed(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`Origin "${origin}" is not allowed by CORS`));
      },
      credentials: true,
      methods: ['GET', 'POST'],
    },
  });

  const adapterClients = await attachRedisAdapter(io, redisClient);

  io.use(authenticateSocket);

  io.on('connection', (socket) => {
    const { user } = socket;

    socket.join(userRoom(user._id.toString()));
    if (user.role === ROLES.ADMIN) {
      socket.join(ADMINS_ROOM);
    }

    // Disconnect at token expiry (Phase 3c hardening)
    const expMs = socket.auth?.exp ? Number(socket.auth.exp) * 1000 : null;
    if (expMs) {
      const delay = Math.max(0, expMs - Date.now());
      const timer = setTimeout(() => {
        try { socket.emit('auth:expired', { message: 'Access token expired' }); } catch {}
        try { socket.disconnect(true); } catch {}
      }, delay);
      socket.on('disconnect', () => clearTimeout(timer));
    }

    socket.on('order:subscribe', async (payload, ack) => {
      const respond = typeof ack === 'function' ? ack : () => {};

      try {
        await requireFreshSocketUser(socket);
        const { orderId } = subscribeOrderSchema.parse(payload ?? {});
        const order = await getOrderForUser({ orderId, user: socket.user });
        await socket.join(orderRoom(orderId));
        respond({ ok: true, data: { orderId, status: order.status } });
      } catch (error) {
        handleSocketError(respond, error);
      }
    });

    socket.on('order:unsubscribe', (payload, ack) => {
      const respond = typeof ack === 'function' ? ack : () => {};

      try {
        const { orderId } = subscribeOrderSchema.parse(payload ?? {});
        socket.leave(orderRoom(orderId));
        respond({ ok: true, data: { orderId } });
      } catch (error) {
        handleSocketError(respond, error);
      }
    });

    socket.on('location:update', async (payload, ack) => {
      const respond = typeof ack === 'function' ? ack : () => {};

      try {
        const fresh = await requireFreshSocketUser(socket);
        if (fresh.role !== ROLES.DRIVER) {
          throw ApiError.forbidden('FORBIDDEN', 'Only drivers can send location updates');
        }
        const input = socketLocationUpdateSchema.parse(payload ?? {});

        // Same key/limit as the REST location endpoint, so a driver cannot
        // double their GPS budget by alternating between transports.
        const limit = await consumeLocationRateLimit(socket.user._id);
        if (!limit.allowed) {
          const retryAfterSeconds = Math.max(
            1,
            Math.ceil((limit.resetAt - Date.now()) / 1000),
          );
          throw ApiError.tooManyRequests(
            'TOO_MANY_REQUESTS',
            'Too many location updates. Please slow down.',
            { retryAfterSeconds },
          );
        }

        const location = await recordDriverLocation({
          actor: socket.user,
          orderId: input.orderId,
          input,
        });
        respond({ ok: true, data: { location } });
      } catch (error) {
        handleSocketError(respond, error);
      }
    });

    socket.on('driver:availability:update', async (payload, ack) => {
      const respond = typeof ack === 'function' ? ack : () => {};

      try {
        const input = driverAvailabilitySchema.parse(payload ?? {});

        const limit = await consumeLocationRateLimit(socket.user._id);
        if (!limit.allowed) {
          const retryAfterSeconds = Math.max(
            1,
            Math.ceil((limit.resetAt - Date.now()) / 1000),
          );
          throw ApiError.tooManyRequests(
            'TOO_MANY_REQUESTS',
            'Too many availability updates. Please slow down.',
            { retryAfterSeconds },
          );
        }

        const profile = await updateDriverAvailability({ actor: socket.user, input });
        respond({ ok: true, data: { profile } });
      } catch (error) {
        handleSocketError(respond, error);
      }
    });
  });

  const unsubscribe = forwardDomainEvents(io);
  cleanups.set(io, { unsubscribe, adapterClients });
  return io;
}

export async function closeSocketServer(io) {
  if (!io) return;

  const cleanup = cleanups.get(io);
  if (cleanup) {
    cleanup.unsubscribe();
    cleanups.delete(io);
  }

  await new Promise((resolve) => {
    io.close(() => resolve());
  });

  if (cleanup?.adapterClients) {
    await Promise.allSettled([
      closeRedisClient(cleanup.adapterClients.pubClient),
      closeRedisClient(cleanup.adapterClients.subClient),
    ]);
  }
}
