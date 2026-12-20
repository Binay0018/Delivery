import { Router } from 'express';
import { ROLES } from '../constants/roles.js';
import { createQuote, estimateFare } from '../controllers/pricing.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { createQuoteSchema } from '../validators/pricing.validator.js';

const router = Router();

router.use(authenticate);

// Only customers can request a fare quote; the quote is owned by that customer
// and can be redeemed exactly once when creating an order.
router.post('/estimate', validate({ body: createQuoteSchema }), estimateFare);
router.post('/quote', authorize(ROLES.CUSTOMER), validate({ body: createQuoteSchema }), createQuote);

export default router;
