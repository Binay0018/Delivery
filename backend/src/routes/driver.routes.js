import { Router } from 'express';
import { ROLES } from '../constants/roles.js';
import {
  acceptOffer,
  declineOffer,
  downloadMyDocument,
  getMyProfile,
  listMyOffers,
  updateMyAvailability,
  updateMyProfile,
  uploadMyDocument,
} from '../controllers/driver.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { locationRateLimiter } from '../middleware/rateLimit.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  declineOfferSchema,
  driverAvailabilitySchema,
  driverDocumentParamsSchema,
  driverDocumentUploadSchema,
  driverOfferParamsSchema,
  driverProfileSchema,
  listDriverOffersQuerySchema,
} from '../validators/driver.validator.js';

const router = Router();

// Every driver endpoint requires a valid access token AND the driver role.
router.use(authenticate, authorize(ROLES.DRIVER));

router.get('/me', getMyProfile);

router.put('/me/profile', validate({ body: driverProfileSchema }), updateMyProfile);

router.post(
  '/me/documents',
  validate({ body: driverDocumentUploadSchema }),
  uploadMyDocument,
);

router.get(
  '/me/documents/:documentId',
  validate({ params: driverDocumentParamsSchema }),
  downloadMyDocument,
);

router.patch(
  '/me/availability',
  validate({ body: driverAvailabilitySchema }),
  locationRateLimiter,
  updateMyAvailability,
);

router.get(
  '/me/offers',
  validate({ query: listDriverOffersQuerySchema }),
  listMyOffers,
);

router.post(
  '/me/offers/:offerId/accept',
  validate({ params: driverOfferParamsSchema }),
  acceptOffer,
);

router.post(
  '/me/offers/:offerId/decline',
  validate({ params: driverOfferParamsSchema, body: declineOfferSchema }),
  declineOffer,
);

export default router;
