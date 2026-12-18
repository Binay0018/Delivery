export const NOTIFICATION_TYPES = Object.freeze({
  ORDER_ASSIGNED: 'order_assigned',
  ORDER_STATUS_CHANGED: 'order_status_changed',
  ORDER_CANCELLED: 'order_cancelled',
});

export const ALL_NOTIFICATION_TYPES = Object.freeze(Object.values(NOTIFICATION_TYPES));
