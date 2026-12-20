import { Router } from 'express';
import { z } from 'zod';
import { ROLES } from '../constants/roles.js';
import {
  downloadDriverDocument,
  listDrivers,
  listUsers,
  reviewDriver,
  triggerOrderDispatch,
  updateUserRole,
} from '../controllers/admin.controller.js';
import { listDriverLocations } from '../controllers/location.controller.js';
import { assignDriver } from '../services/order.service.js';
import { adminListOrders, adminGetOrder, adminListDrivers, adminGetDriver, adminApproveDriver, adminListPayments, adminListPayouts, adminListVehicleTypes, adminUpdateVehicleType, adminListAuditLogs, adminAnalyticsSummary, adminLive, adminOutbox } from '../controllers/adminApi.controller.js';
import { adminOrdersQuerySchema, adminDriversQuerySchema, adminPaymentsQuerySchema, adminPayoutsQuerySchema, adminAuditQuerySchema, adminOutboxQuerySchema, adminAnalyticsQuerySchema, adminLiveQuerySchema, adminVehicleTypesQuerySchema } from '../validators/adminApi.validator.js';
import { overrideOrderOtp, markPayoutPaid, refundPaymentById, listIssues, resolveIssue } from '../controllers/phase3.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { idempotent } from '../middleware/idempotency.middleware.js';
import {
  listUsersQuerySchema,
  updateUserRoleSchema,
  userIdParamsSchema,
} from '../validators/admin.validator.js';
import {
  driverAdminDocumentParamsSchema,
  driverApprovalSchema,
  driverIdParamsSchema,
  listDriversQuerySchema,
} from '../validators/driver.validator.js';
import { driverLocationsQuerySchema } from '../validators/location.validator.js';
import { orderIdParamsSchema } from '../validators/order.validator.js';
import { otpOverrideSchema } from '../validators/phase3.validator.js';

const router = Router();

// Every route below this line requires a valid access token AND the admin role.
router.use(authenticate, authorize(ROLES.ADMIN));

router.get('/users', validate({ query: listUsersQuerySchema }), listUsers);

router.patch(
  '/users/:userId/role',
  validate({ params: userIdParamsSchema, body: updateUserRoleSchema }),
  updateUserRole,
);

// Driver onboarding approval queue and private document review.
router.get('/drivers', validate({ query: adminDriversQuerySchema }), adminListDrivers);

router.patch(
  '/drivers/:driverId/approval',
  validate({ params: driverIdParamsSchema }),
  adminApproveDriver,
);

router.get(
  '/drivers/:driverId/documents/:documentId',
  validate({ params: driverAdminDocumentParamsSchema }),
  downloadDriverDocument,
);

// Manually trigger the nearest-driver dispatch wave for a pending order.
router.post(
  '/orders/:orderId/dispatch',
  validate({ params: orderIdParamsSchema }),
  triggerOrderDispatch,
);
router.post(
  '/orders/:orderId/assign',
  validate({ params: orderIdParamsSchema, body: z.object({ driverId: z.string().regex(/^[a-fA-F0-9]{24}$/) }).strict() }),
  async (req, res) => {
    const order = await assignDriver({ actor: req.user, orderId: req.validated.params.orderId, driverId: req.validated.body.driverId });
    return res.status(200).json({ success: true, data: { order } });
  },
);

// Unlock/override a locked OTP with a reason (logged to status history).
router.post(
  '/orders/:orderId/otp/override',
  validate({ params: orderIdParamsSchema, body: otpOverrideSchema }),
  overrideOrderOtp,
);

router.post(
  '/orders/:orderId/refund',
  idempotent('admin_refund'),
  validate({ params: orderIdParamsSchema }),
  async (req, res) => {
    const { createRefund } = await import('../services/payment.service.js');
    const payment = await createRefund({ actor: req.user, orderId: req.validated.params.orderId, amountPaise: req.body?.amountPaise, reason: req.body?.reason });
    res.status(200).json({ success: true, data: { payment } });
  },
);

router.post(
  '/payouts/:payoutId/mark-paid',
  validate({ params: z.object({ payoutId: z.string().regex(/^[0-9a-fA-F]{24}$/) }).strict() }),
  markPayoutPaid,
);

// Live map of the latest shared location per driver.
router.get(
  '/driver-locations',
  validate({ query: driverLocationsQuerySchema }),
  listDriverLocations,
);

router.post(
  '/payments/:paymentId/refund',
  idempotent('admin_refund_payment'),
  validate({ params: z.object({ paymentId: z.string().regex(/^[0-9a-fA-F]{24}$/) }).strict() }),
  refundPaymentById,
);

router.get('/issues', listIssues);
router.patch('/issues/:issueId', validate({ params: z.object({ issueId: z.string().regex(/^[0-9a-fA-F]{24}$/) }).strict() }), resolveIssue);

router.get('/orders', validate({ query: adminOrdersQuerySchema }), adminListOrders);
router.get('/orders/:orderId', validate({ params: orderIdParamsSchema }), adminGetOrder);
router.get('/drivers/:driverId', validate({ params: driverIdParamsSchema }), adminGetDriver);
router.get('/payments', validate({ query: adminPaymentsQuerySchema }), adminListPayments);
router.get('/payouts', validate({ query: adminPayoutsQuerySchema }), adminListPayouts);
router.get('/vehicle-types', validate({ query: adminVehicleTypesQuerySchema }), adminListVehicleTypes);
router.patch('/vehicle-types/:key', adminUpdateVehicleType);
router.get('/audit-logs', validate({ query: adminAuditQuerySchema }), adminListAuditLogs);
router.get('/analytics/summary', validate({ query: adminAnalyticsQuerySchema }), adminAnalyticsSummary);
router.get('/live', validate({ query: adminLiveQuerySchema }), adminLive);
router.get('/outbox', validate({ query: adminOutboxQuerySchema }), adminOutbox);

export default router;
