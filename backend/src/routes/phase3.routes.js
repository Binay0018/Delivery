import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { idempotent } from '../middleware/idempotency.middleware.js';
import { ROLES } from '../constants/roles.js';
import { orderIdParamsSchema } from '../validators/phase3.validator.js';
import { createPayment, getPayment, getOrderOtp, myEarnings, myWallet, webhook, mockGateway, settleDues } from '../controllers/phase3.controller.js';

const router = Router();

// Public webhooks (signature-verified; no JWT)
router.post('/webhooks/payments/:provider', webhook);
router.post('/mock-gateway/payments/:paymentId/action', mockGateway);

router.post('/orders/:orderId/payments', authenticate, authorize(ROLES.CUSTOMER), idempotent('create_payment'), validate({ params: orderIdParamsSchema }), createPayment);
router.get('/orders/:orderId/payment', authenticate, authorize(ROLES.CUSTOMER, ROLES.ADMIN, ROLES.DRIVER), validate({ params: orderIdParamsSchema }), getPayment);

// Customer-only: returns the current OTP for the active stage (derived, not stored as plaintext).
router.get('/orders/:orderId/otp', authenticate, authorize(ROLES.CUSTOMER), validate({ params: orderIdParamsSchema }), getOrderOtp);

router.get('/drivers/me/earnings', authenticate, authorize(ROLES.DRIVER), myEarnings);
router.get('/drivers/me/wallet', authenticate, authorize(ROLES.DRIVER), myWallet);
router.post('/payments/dues/settle', authenticate, authorize(ROLES.CUSTOMER), settleDues);

export default router;
