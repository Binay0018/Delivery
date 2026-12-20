export const NOTIFICATION_TYPES = Object.freeze({
  ORDER_ASSIGNED: 'order_assigned',
  ORDER_STATUS_CHANGED: 'order_status_changed',
  ORDER_CANCELLED: 'order_cancelled',
  OFFER_RECEIVED: 'offer_received',
  DRIVER_APPROVED: 'driver_approved',
  DRIVER_REJECTED: 'driver_rejected',
  ISSUE_CREATED: 'issue_created',
});

export const ALL_NOTIFICATION_TYPES = Object.freeze(Object.values(NOTIFICATION_TYPES));
