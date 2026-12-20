import { Router } from 'express';
import { ROLES } from '../constants/roles.js';
import {
  assignDriver,
  cancelOrder,
  createOrder,
  getOrder,
  listOrders,
  retryDispatch,
  updateOrderStatus,
} from '../controllers/order.controller.js';
import {
  getLatestLocation,
  getLocationHistory,
  shareLocation,
} from '../controllers/location.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { idempotent } from '../middleware/idempotency.middleware.js';
import { locationRateLimiter } from '../middleware/rateLimit.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  locationHistoryQuerySchema,
  recordLocationSchema,
} from '../validators/location.validator.js';
import {
  assignOrderSchema,
  cancelOrderSchema,
  createOrderSchema,
  listOrdersQuerySchema,
  orderIdParamsSchema,
  updateOrderStatusSchema,
} from '../validators/order.validator.js';

const router = Router();

// Every order endpoint requires a valid access token.
router.use(authenticate);

// Customers create orders. Drivers and admins cannot create orders on a
// customer's behalf.
router.post(
  '/',
  authorize(ROLES.CUSTOMER),
  idempotent('create_order'),
  validate({ body: createOrderSchema }),
  createOrder,
);

// List is role-scoped inside the service: customer -> own, driver -> assigned,
// admin -> all.
router.get('/', validate({ query: listOrdersQuerySchema }), listOrders);

router.get('/:orderId', validate({ params: orderIdParamsSchema }), getOrder);

// Admin dispatches a pending order to a driver.
router.patch(
  '/:orderId/assign',
  authorize(ROLES.ADMIN),
  validate({ params: orderIdParamsSchema, body: assignOrderSchema }),
  assignDriver,
);

// Drivers progress their assigned order; admins may override operationally.
router.patch(
  '/:orderId/status',
  authorize(ROLES.DRIVER, ROLES.ADMIN),
  idempotent('update_order_status'),
  validate({ params: orderIdParamsSchema, body: updateOrderStatusSchema }),
  updateOrderStatus,
);

// Customers cancel their own order before pickup; admins may cancel any
// non-terminal order.
router.patch(
  '/:orderId/cancel',
  authorize(ROLES.CUSTOMER, ROLES.ADMIN),
  validate({ params: orderIdParamsSchema, body: cancelOrderSchema }),
  cancelOrder,
);

// Customer/Admin retries dispatch after no_driver_found.
router.post(
  '/:orderId/retry-dispatch',
  authorize(ROLES.CUSTOMER, ROLES.ADMIN),
  validate({ params: orderIdParamsSchema }),
  retryDispatch,
);

// Live GPS tracking. The assigned driver posts readings; anyone allowed to
// read the order (owner, assigned driver, admin) can read its latest location
// and history.
router.post(
  '/:orderId/location',
  authorize(ROLES.DRIVER),
  validate({ params: orderIdParamsSchema, body: recordLocationSchema }),
  locationRateLimiter,
  shareLocation,
);

router.get(
  '/:orderId/location',
  validate({ params: orderIdParamsSchema }),
  getLatestLocation,
);

router.get(
  '/:orderId/location/history',
  validate({ params: orderIdParamsSchema, query: locationHistoryQuerySchema }),
  getLocationHistory,
);

export default router;
