import { EventEmitter } from 'node:events';

/**
 * Process-local domain event bus.
 *
 * REST services emit domain events after successful writes; the Socket.IO layer
 * listens and fans them out to the right rooms. This keeps order/location
 * services free of any Socket.IO dependency (they stay testable and reusable).
 *
 * NOTE: an in-memory EventEmitter only reaches sockets connected to THIS
 * process. The Socket.IO Redis adapter (Day 4) forwards the resulting room
 * broadcasts across instances, while each instance still consumes domain
 * events locally (e.g. persisted notifications are created once per write).
 */
export const ORDER_EVENT_NAMES = Object.freeze({
  UPDATED: 'order.updated',
  LOCATION: 'order.location',
  NOTIFICATION_CREATED: 'notification.created',
});

export const DRIVER_EVENT_NAMES = Object.freeze({
  UPDATED: 'driver.updated',
});

export const OFFER_EVENT_NAMES = Object.freeze({
  UPDATED: 'offer.updated',
});

export const orderEvents = new EventEmitter();
orderEvents.setMaxListeners(50);
