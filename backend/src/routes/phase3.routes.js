import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES } from '../constants/roles.js';
import { orderIdParamsSchema, sendOtpSchema, verifyOtpSchema } from '../validators/phase3.validator.js';
import { collectCod, confirmPayment, createIntent, myEarnings, sendOtp, verifyOtp } from '../controllers/phase3.controller.js';

const router = Router();

router.post('/orders/:orderId/payment/intent', authenticate, authorize(ROLES.CUSTOMER), validate({ params: orderIdParamsSchema }), createIntent);
router.post('/orders/:orderId/payment/confirm', authenticate, authorize(ROLES.CUSTOMER), validate({ params: orderIdParamsSchema }), confirmPayment);
router.post('/orders/:orderId/payment/collect-cod', authenticate, authorize(ROLES.DRIVER), validate({ params: orderIdParamsSchema }), collectCod);

router.post('/orders/:orderId/otp/send', authenticate, authorize(ROLES.DRIVER), validate({ params: orderIdParamsSchema, body: sendOtpSchema }), sendOtp);
router.post('/orders/:orderId/otp/verify', authenticate, authorize(ROLES.DRIVER), validate({ params: orderIdParamsSchema, body: verifyOtpSchema }), verifyOtp);

router.get('/drivers/me/earnings', authenticate, authorize(ROLES.DRIVER), myEarnings);

export default router;
