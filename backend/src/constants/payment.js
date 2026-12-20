export const PAYMENT_METHOD = Object.freeze({
  COD: 'cod',
  ONLINE: 'online',
  MOCK_UPI: 'mock_upi',
});

export const PAYMENT_STATUS = Object.freeze({
  NOT_REQUIRED: 'not_required',
  PENDING: 'pending',
  AUTHORIZED: 'authorized',
  PAID: 'paid',
  FAILED: 'failed',
  REFUNDED: 'refunded',
  PARTIALLY_REFUNDED: 'partially_refunded',
});

export const ALL_PAYMENT_METHODS = Object.freeze(Object.values(PAYMENT_METHOD));
export const ALL_PAYMENT_STATUSES = Object.freeze(Object.values(PAYMENT_STATUS));
