import { PAYMENT_METHOD, PAYMENT_STATUS } from '../constants/payment.js';
import { ORDER_STATUS } from '../constants/orderStatus.js';
import { ROLES } from '../constants/roles.js';
import { Order } from '../models/order.model.js';
import { ApiError } from '../utils/ApiError.js';
import { idOf, sameId } from '../utils/ids.js';

function ensurePayment(order) {
  if (!order.payment) {
    order.payment = {
      method: PAYMENT_METHOD.COD,
      status: PAYMENT_STATUS.PENDING,
      amount: order.pricing?.total ?? 0,
      currency: order.pricing?.currency || 'INR',
      provider: 'mock',
      providerRef: null,
      paidAt: null,
    };
  }
  return order.payment;
}

export async function createPaymentIntent({ actor, orderId }) {
  const order = await Order.findById(orderId);
  if (!order) throw ApiError.notFound('ORDER_NOT_FOUND', 'Order not found');
  if (actor.role === ROLES.CUSTOMER && !sameId(order.customer, actor._id)) {
    throw ApiError.forbidden('ORDER_ACCESS_DENIED', 'You can only pay for your own orders');
  }
  if ([ORDER_STATUS.CANCELLED, ORDER_STATUS.DELIVERED].includes(order.status)) {
    throw ApiError.conflict('ORDER_NOT_PAYABLE', 'This order cannot be paid in its current state');
  }

  const payment = ensurePayment(order);
  if (payment.status === PAYMENT_STATUS.PAID) return order;

  // Mock provider: create deterministic provider reference (idempotent).
  payment.provider = 'mock';
  payment.providerRef = payment.providerRef || `mockpay_${idOf(order._id)}`;
  if (payment.method === PAYMENT_METHOD.COD) {
    payment.status = PAYMENT_STATUS.PENDING; // collected on delivery
  } else {
    payment.status = PAYMENT_STATUS.PENDING;
  }
  await order.save();
  return order;
}

export async function confirmMockPayment({ actor, orderId }) {
  const order = await Order.findById(orderId);
  if (!order) throw ApiError.notFound('ORDER_NOT_FOUND', 'Order not found');
  if (actor.role === ROLES.CUSTOMER && !sameId(order.customer, actor._id)) {
    throw ApiError.forbidden('ORDER_ACCESS_DENIED', 'You can only confirm payment for your own orders');
  }
  const payment = ensurePayment(order);
  if (payment.status === PAYMENT_STATUS.PAID) return order;
  if (payment.method === PAYMENT_METHOD.COD) {
    throw ApiError.badRequest('COD_NOT_CONFIRMABLE', 'Cash on delivery is collected at delivery time');
  }
  payment.status = PAYMENT_STATUS.PAID;
  payment.paidAt = new Date();
  payment.provider = 'mock';
  payment.providerRef = payment.providerRef || `mockpay_${idOf(order._id)}`;
  await order.save();
  return order;
}

export async function markCodCollected({ actor, orderId }) {
  const order = await Order.findById(orderId);
  if (!order) throw ApiError.notFound('ORDER_NOT_FOUND', 'Order not found');
  if (actor.role !== ROLES.DRIVER || !sameId(order.driver, actor._id)) {
    throw ApiError.forbidden('ORDER_ACCESS_DENIED', 'Only the assigned driver can collect COD');
  }
  const payment = ensurePayment(order);
  if (payment.method !== PAYMENT_METHOD.COD) {
    throw ApiError.badRequest('NOT_COD_ORDER', 'This order is not cash on delivery');
  }
  if (payment.status === PAYMENT_STATUS.PAID) return order;
  payment.status = PAYMENT_STATUS.PAID;
  payment.paidAt = new Date();
  payment.provider = 'mock';
  payment.providerRef = payment.providerRef || `mockpay_${idOf(order._id)}`;
  await order.save();
  return order;
}
