import { Router } from 'express';
import { ROLES } from '../constants/roles.js';
import { listUsers, updateUserRole } from '../controllers/admin.controller.js';
import { listDriverLocations } from '../controllers/location.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  listUsersQuerySchema,
  updateUserRoleSchema,
  userIdParamsSchema,
} from '../validators/admin.validator.js';
import { driverLocationsQuerySchema } from '../validators/location.validator.js';

const router = Router();

// Every route below this line requires a valid access token AND the admin role.
router.use(authenticate, authorize(ROLES.ADMIN));

router.get('/users', validate({ query: listUsersQuerySchema }), listUsers);

router.patch(
  '/users/:userId/role',
  validate({ params: userIdParamsSchema, body: updateUserRoleSchema }),
  updateUserRole,
);

// Live map of the latest shared location per driver.
router.get(
  '/driver-locations',
  validate({ query: driverLocationsQuerySchema }),
  listDriverLocations,
);

export default router;
