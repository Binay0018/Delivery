import { ROLES } from './roles.js';

export const ORDER_STATUS = Object.freeze({
  PENDING: 'pending',
  NO_DRIVER_FOUND: 'no_driver_found',
  ASSIGNED: 'assigned',
  PICKED_UP: 'picked_up',
  IN_TRANSIT: 'in_transit',
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
});

export const ALL_ORDER_STATUSES = Object.freeze(Object.values(ORDER_STATUS));

export const TERMINAL_ORDER_STATUSES = Object.freeze([
  ORDER_STATUS.DELIVERED,
  ORDER_STATUS.CANCELLED,
]);

// Drivers may share live GPS only while the order is actively being handled.
// pending = no driver yet; delivered/cancelled = tracking is over.
export const TRACKABLE_ORDER_STATUSES = Object.freeze([
  ORDER_STATUS.ASSIGNED,
  ORDER_STATUS.PICKED_UP,
  ORDER_STATUS.IN_TRANSIT,
]);

/**
 * Order state machine: current status -> statuses reachable in one step.
 *
 *   pending ──▶ assigned ──▶ picked_up ──▶ in_transit ──▶ delivered
 *      │            │
 *      └────────────┴──▶ cancelled
 *
 * delivered and cancelled are terminal: no outgoing transitions.
 */
export const ORDER_TRANSITIONS = Object.freeze({
  [ORDER_STATUS.PENDING]: Object.freeze([ORDER_STATUS.ASSIGNED, ORDER_STATUS.NO_DRIVER_FOUND, ORDER_STATUS.CANCELLED]),
  [ORDER_STATUS.NO_DRIVER_FOUND]: Object.freeze([ORDER_STATUS.PENDING, ORDER_STATUS.ASSIGNED, ORDER_STATUS.CANCELLED]),
  [ORDER_STATUS.ASSIGNED]: Object.freeze([ORDER_STATUS.PICKED_UP, ORDER_STATUS.CANCELLED]),
  [ORDER_STATUS.PICKED_UP]: Object.freeze([ORDER_STATUS.IN_TRANSIT]),
  [ORDER_STATUS.IN_TRANSIT]: Object.freeze([ORDER_STATUS.DELIVERED]),
  [ORDER_STATUS.DELIVERED]: Object.freeze([]),
  [ORDER_STATUS.CANCELLED]: Object.freeze([]),
});

/**
 * Which roles may perform each transition.
 * Ownership rules are applied on top of this in the order service:
 * - customers may only read/cancel their own orders;
 * - drivers may only progress orders assigned to them;
 * - admins may assign, cancel, or override driver progress.
 */
export const ORDER_TRANSITION_ROLES = Object.freeze({
  [ORDER_STATUS.PENDING]: Object.freeze({
    [ORDER_STATUS.ASSIGNED]: Object.freeze([ROLES.ADMIN]),
    [ORDER_STATUS.NO_DRIVER_FOUND]: Object.freeze([ROLES.ADMIN]),
    [ORDER_STATUS.CANCELLED]: Object.freeze([ROLES.CUSTOMER, ROLES.ADMIN]),
  }),
  [ORDER_STATUS.NO_DRIVER_FOUND]: Object.freeze({
    [ORDER_STATUS.PENDING]: Object.freeze([ROLES.CUSTOMER, ROLES.ADMIN]),
    [ORDER_STATUS.ASSIGNED]: Object.freeze([ROLES.ADMIN]),
    [ORDER_STATUS.CANCELLED]: Object.freeze([ROLES.CUSTOMER, ROLES.ADMIN]),
  }),
  [ORDER_STATUS.ASSIGNED]: Object.freeze({
    [ORDER_STATUS.PICKED_UP]: Object.freeze([ROLES.DRIVER, ROLES.ADMIN]),
    [ORDER_STATUS.CANCELLED]: Object.freeze([ROLES.CUSTOMER, ROLES.ADMIN]),
  }),
  [ORDER_STATUS.PICKED_UP]: Object.freeze({
    [ORDER_STATUS.IN_TRANSIT]: Object.freeze([ROLES.DRIVER, ROLES.ADMIN]),
  }),
  [ORDER_STATUS.IN_TRANSIT]: Object.freeze({
    [ORDER_STATUS.DELIVERED]: Object.freeze([ROLES.DRIVER, ROLES.ADMIN]),
  }),
});

export function canTransition(fromStatus, toStatus) {
  return ORDER_TRANSITIONS[fromStatus]?.includes(toStatus) ?? false;
}

export function rolesAllowedForTransition(fromStatus, toStatus) {
  return ORDER_TRANSITION_ROLES[fromStatus]?.[toStatus] ?? [];
}

export function isTerminalStatus(status) {
  return TERMINAL_ORDER_STATUSES.includes(status);
}
