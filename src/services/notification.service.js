import { ORDER_STATUS } from '../constants/orderStatus.js';
import { NOTIFICATION_TYPES } from '../constants/notification.js';
import { ORDER_EVENT_NAMES, orderEvents } from '../events/orderEvents.js';
import { Notification } from '../models/notification.model.js';
import { ApiError } from '../utils/ApiError.js';
import { idOf } from '../utils/ids.js';

let listenersRegistered = false;

function statusCopy(status, orderNumber) {
  switch (status) {
    case ORDER_STATUS.PICKED_UP:
      return {
        title: 'Order picked up',
        message: `Order ${orderNumber} has been picked up.`,
      };
    case ORDER_STATUS.IN_TRANSIT:
      return {
        title: 'Order in transit',
        message: `Order ${orderNumber} is on the way.`,
      };
    case ORDER_STATUS.DELIVERED:
      return {
        title: 'Order delivered',
        message: `Order ${orderNumber} has been delivered.`,
      };
    default:
      return {
        title: 'Order updated',
        message: `Order ${orderNumber} is now ${status}.`,
      };
  }
}

/**
 * Converts one order domain event into per-user notification documents.
 * The actor who caused the event is never notified about their own action.
 */
function buildNotificationDocs({ action, order, actorId }) {
  const payload = typeof order.toJSON === 'function' ? order.toJSON() : order;
  const orderId = idOf(payload.id ?? payload._id ?? payload);
  const orderNumber = payload.orderNumber;
  const customerId = idOf(payload.customer);
  const driverId = idOf(payload.driver);
  const actor = actorId ? idOf(actorId) : null;

  const recipients = new Map();

  function add(userId, type, title, message) {
    if (!userId || userId === actor) return;
    const key = userId.toLowerCase();
    if (recipients.has(key)) return;

    recipients.set(key, {
      user: userId,
      type,
      title,
      message,
      data: {
        orderId,
        orderNumber,
        status: payload.status,
      },
    });
  }

  if (action === 'assigned') {
    add(
      customerId,
      NOTIFICATION_TYPES.ORDER_ASSIGNED,
      'Driver assigned',
      `A driver has been assigned to order ${orderNumber}.`,
    );
    add(
      driverId,
      NOTIFICATION_TYPES.ORDER_ASSIGNED,
      'New delivery assigned',
      `Order ${orderNumber} has been assigned to you.`,
    );
  } else if (action === 'status_updated') {
    const copy = statusCopy(payload.status, orderNumber);
    add(customerId, NOTIFICATION_TYPES.ORDER_STATUS_CHANGED, copy.title, copy.message);
  } else if (action === 'cancelled') {
    add(
      customerId,
      NOTIFICATION_TYPES.ORDER_CANCELLED,
      'Order cancelled',
      `Order ${orderNumber} has been cancelled.`,
    );
    add(
      driverId,
      NOTIFICATION_TYPES.ORDER_CANCELLED,
      'Delivery cancelled',
      `Order ${orderNumber} has been cancelled.`,
    );
  }

  return [...recipients.values()];
}

export async function handleOrderLifecycleEvent(event) {
  const docs = buildNotificationDocs(event);
  if (docs.length === 0) return [];

  const created = await Notification.insertMany(docs);

  for (const notification of created) {
    orderEvents.emit(ORDER_EVENT_NAMES.NOTIFICATION_CREATED, {
      notification: notification.toJSON(),
    });
  }

  return created;
}

/**
 * Wires the notification consumer to the process-local domain bus.
 * Called once from app.js so every HTTP/server entry point gets notifications.
 */
export function registerNotificationListeners() {
  if (listenersRegistered) return;
  listenersRegistered = true;

  orderEvents.on(ORDER_EVENT_NAMES.UPDATED, (event) => {
    handleOrderLifecycleEvent(event).catch((error) => {
      console.error('[notifications] Failed to create notifications:', error);
    });
  });
}

export async function listNotifications({ userId, filters }) {
  const filter = { user: userId };
  if (filters.unread === true) {
    filter.readAt = null;
  }

  const skip = (filters.page - 1) * filters.limit;

  const [notifications, total, unreadCount] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(filters.limit),
    Notification.countDocuments(filter),
    Notification.countDocuments({ user: userId, readAt: null }),
  ]);

  return {
    notifications,
    meta: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.ceil(total / filters.limit),
      unreadCount,
    },
  };
}

export async function markNotificationRead({ userId, notificationId }) {
  const notification = await Notification.findOne({
    _id: notificationId,
    user: userId,
  });

  if (!notification) {
    throw ApiError.notFound('NOTIFICATION_NOT_FOUND', 'Notification not found');
  }

  // Marking an already-read notification is idempotent.
  if (!notification.readAt) {
    notification.readAt = new Date();
    await notification.save();
  }

  return notification;
}

export async function markAllNotificationsRead({ userId }) {
  const now = new Date();
  const result = await Notification.updateMany(
    { user: userId, readAt: null },
    { $set: { readAt: now } },
  );

  return { modifiedCount: result.modifiedCount };
}
