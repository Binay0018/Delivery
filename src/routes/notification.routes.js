import { Router } from 'express';
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../controllers/notification.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  listNotificationsQuerySchema,
  notificationIdParamsSchema,
} from '../validators/notification.validator.js';

const router = Router();

// Every notification endpoint requires a valid access token and is scoped to
// the authenticated user.
router.use(authenticate);

router.get('/', validate({ query: listNotificationsQuerySchema }), listNotifications);

router.patch('/read-all', markAllNotificationsRead);

router.patch(
  '/:notificationId/read',
  validate({ params: notificationIdParamsSchema }),
  markNotificationRead,
);

export default router;
