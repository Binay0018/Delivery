import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES } from '../constants/roles.js';
import { orderIdParamsSchema } from '../validators/phase3.validator.js';
import { collectCod, confirmPayment, createIntent, getOrderOtp, myEarnings } from '../controllers/phase3.controller.js';

const router = Router();

router.post('/orders/:orderId/payment/intent', authenticate, authorize(ROLES.CUSTOMER), validate({ params: orderIdParamsSchema }), createIntent);
router.post('/orders/:orderId/payment/confirm', authenticate, authorize(ROLES.CUSTOMER), validate({ params: orderIdParamsSchema }), confirmPayment);
router.post('/orders/:orderId/payment/collect-cod', authenticate, authorize(ROLES.DRIVER), validate({ params: orderIdParamsSchema }), collectCod);

// Customer-only: returns the current OTP for the active stage (derived, not stored as plaintext).
router.get('/orders/:orderId/otp', authenticate, authorize(ROLES.CUSTOMER), validate({ params: orderIdParamsSchema }), getOrderOtp);

router.get('/drivers/me/earnings', authenticate, authorize(ROLES.DRIVER), myEarnings);

export default router;
