export const DRIVER_APPROVAL_STATUS = Object.freeze({
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
});

export const ALL_DRIVER_APPROVAL_STATUSES = Object.freeze(
  Object.values(DRIVER_APPROVAL_STATUS),
);

export const DRIVER_DOCUMENT_TYPES = Object.freeze({
  DRIVING_LICENSE: 'driving_license',
  VEHICLE_RC: 'vehicle_rc',
  INSURANCE: 'insurance',
});

export const ALL_DRIVER_DOCUMENT_TYPES = Object.freeze(
  Object.values(DRIVER_DOCUMENT_TYPES),
);

export const REQUIRED_DRIVER_DOCUMENT_TYPES = Object.freeze([
  DRIVER_DOCUMENT_TYPES.DRIVING_LICENSE,
  DRIVER_DOCUMENT_TYPES.VEHICLE_RC,
  DRIVER_DOCUMENT_TYPES.INSURANCE,
]);

export const DRIVER_DOCUMENT_LABELS = Object.freeze({
  [DRIVER_DOCUMENT_TYPES.DRIVING_LICENSE]: 'Driving licence',
  [DRIVER_DOCUMENT_TYPES.VEHICLE_RC]: 'Vehicle registration certificate',
  [DRIVER_DOCUMENT_TYPES.INSURANCE]: 'Vehicle insurance',
});

export const ALLOWED_DRIVER_DOCUMENT_MIME_TYPES = Object.freeze([
  'application/pdf',
  'image/jpeg',
  'image/png',
]);

export const MAX_DRIVER_DOCUMENT_BYTES = 2 * 1024 * 1024;

export const OFFER_STATUS = Object.freeze({
  PENDING: 'pending',
  ACCEPTED: 'accepted',
  DECLINED: 'declined',
  EXPIRED: 'expired',
  CANCELLED: 'cancelled',
});

export const ALL_OFFER_STATUSES = Object.freeze(Object.values(OFFER_STATUS));

export const ACTIVE_DELIVERY_STATUSES = Object.freeze([
  'assigned',
  'picked_up',
  'in_transit',
]);

export const DISPATCH_STATUS = Object.freeze({
  SEARCHING: 'searching',
  EXHAUSTED: 'exhausted',
  ASSIGNED: 'assigned',
  CANCELLED: 'cancelled',
});

export const ALL_DISPATCH_STATUSES = Object.freeze(Object.values(DISPATCH_STATUS));
