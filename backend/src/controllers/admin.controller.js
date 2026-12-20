import { sendDocument } from './driver.controller.js';
import {
  listUsers as listUsersService,
  updateUserRole as updateUserRoleService,
} from '../services/admin.service.js';
import { dispatchOrder, retryOrderDispatch } from '../services/dispatch.service.js';
import { ORDER_STATUS } from '../constants/orderStatus.js';
import { Order } from '../models/order.model.js';
import {
  downloadDriverDocument as downloadDriverDocumentService,
  listDriversForAdmin as listDriversForAdminService,
  reviewDriver as reviewDriverService,
} from '../services/driver.service.js';

export async function listUsers(req, res) {
  const { users, meta } = await listUsersService(req.validated.query);

  return res.status(200).json({
    success: true,
    data: { users },
    meta,
  });
}

export async function updateUserRole(req, res) {
  const user = await updateUserRoleService({
    actorId: req.user._id.toString(),
    userId: req.validated.params.userId,
    role: req.validated.body.role,
  });

  return res.status(200).json({
    success: true,
    data: { user },
  });
}

export async function listDrivers(req, res) {
  const { drivers, meta } = await listDriversForAdminService({
    filters: req.validated.query,
  });

  return res.status(200).json({
    success: true,
    data: { drivers },
    meta,
  });
}

export async function reviewDriver(req, res) {
  const driver = await reviewDriverService({
    actor: req.user,
    driverId: req.validated.params.driverId,
    status: req.validated.body.status,
    reason: req.validated.body.reason,
  });

  return res.status(200).json({
    success: true,
    data: { driver },
  });
}

export async function downloadDriverDocument(req, res) {
  const document = await downloadDriverDocumentService({
    actor: req.user,
    driverId: req.validated.params.driverId,
    documentId: req.validated.params.documentId,
  });

  return sendDocument(res, document);
}

export async function triggerOrderDispatch(req, res) {
  const order = await Order.findById(req.validated.params.orderId).select('status');
  if (!order) {
    return res.status(404).json({ success: false, error: { code: 'ORDER_NOT_FOUND', message: 'Order not found' } });
  }

  const result = order.status === ORDER_STATUS.NO_DRIVER_FOUND
    ? await retryOrderDispatch({ actor: req.user, orderId: req.validated.params.orderId })
    : await dispatchOrder({ orderId: req.validated.params.orderId });

  return res.status(200).json({
    success: true,
    data: result,
  });
}
