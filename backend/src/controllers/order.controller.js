import {
  assignDriver as assignDriverService,
  cancelOrder as cancelOrderService,
  createOrder as createOrderService,
  getOrderForUser as getOrderForUserService,
  listOrders as listOrdersService,
  updateOrderStatus as updateOrderStatusService,
} from '../services/order.service.js';
import { retryOrderDispatch } from '../services/dispatch.service.js';

export async function createOrder(req, res) {
  const order = await createOrderService({
    customerId: req.user._id,
    input: req.validated.body,
  });

  return res.status(201).json({
    success: true,
    data: { order },
  });
}

export async function listOrders(req, res) {
  const { orders, meta } = await listOrdersService({
    user: req.user,
    filters: req.validated.query,
  });

  return res.status(200).json({
    success: true,
    data: { orders },
    meta,
  });
}

export async function getOrder(req, res) {
  const order = await getOrderForUserService({
    orderId: req.validated.params.orderId,
    user: req.user,
  });

  return res.status(200).json({
    success: true,
    data: { order },
  });
}

export async function assignDriver(req, res) {
  const order = await assignDriverService({
    actor: req.user,
    orderId: req.validated.params.orderId,
    driverId: req.validated.body.driverId,
  });

  return res.status(200).json({
    success: true,
    data: { order },
  });
}

export async function updateOrderStatus(req, res) {
  const order = await updateOrderStatusService({
    actor: req.user,
    orderId: req.validated.params.orderId,
    toStatus: req.validated.body.status,
    note: req.validated.body.note,
    otp: req.validated.body.otp,
    adminOverrideReason: req.validated.body.adminOverrideReason,
    cashCollected: req.validated.body.cashCollected,
  });

  return res.status(200).json({
    success: true,
    data: { order },
  });
}

export async function cancelOrder(req, res) {
  const order = await cancelOrderService({
    actor: req.user,
    orderId: req.validated.params.orderId,
    reason: req.validated.body.reason,
  });

  return res.status(200).json({
    success: true,
    data: { order },
  });
}

export async function retryDispatch(req, res) {
  const result = await retryOrderDispatch({
    actor: req.user,
    orderId: req.validated.params.orderId,
  });

  return res.status(200).json({
    success: true,
    data: { order: result.order, offers: result.offers, createdCount: result.createdCount },
  });
}
