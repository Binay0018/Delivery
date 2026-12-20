import { Router } from 'express';
import { reversePlace, searchPlaces } from '../controllers/geo.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { geoReverseQuerySchema, geoSearchQuerySchema } from '../validators/geo.validator.js';

const router = Router();

// Address lookups are available to any signed-in role (customers booking,
// drivers navigating) but never anonymously, so third-party geocoder quota is
// not exposed to the public internet.
router.use(authenticate);

router.get('/search', validate({ query: geoSearchQuerySchema }), searchPlaces);
router.get('/reverse', validate({ query: geoReverseQuerySchema }), reversePlace);

export default router;
