import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { idempotent } from '../middleware/idempotency.middleware.js';
import { ROLES } from '../constants/roles.js';
import { orderIdParamsSchema } from '../validators/phase3.validator.js';
<<<<<<< HEAD
import { createPayment, getPayment, verifyPaymentHandler, getOrderOtp, myEarnings, myWallet, webhook, mockGateway, settleDues, requestPayout, submitRating, createIssue } from '../controllers/phase3.controller.js';
=======
import { createPayment, getPayment, getOrderOtp, myEarnings, myWallet, webhook, mockGateway } from '../controllers/phase3.controller.js';
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147

const router = Router();

// Public webhooks (signature-verified; no JWT)
router.post('/webhooks/payments/:provider', webhook);
<<<<<<< HEAD
router.post('/mock-gateway/payments/:paymentId/action', authenticate, authorize(ROLES.CUSTOMER), mockGateway);

router.post('/orders/:orderId/payments', authenticate, authorize(ROLES.CUSTOMER), idempotent('create_payment'), validate({ params: orderIdParamsSchema }), createPayment);
router.get('/orders/:orderId/payment', authenticate, authorize(ROLES.CUSTOMER, ROLES.ADMIN, ROLES.DRIVER), validate({ params: orderIdParamsSchema }), getPayment);
router.post('/orders/:orderId/payment/verify', authenticate, authorize(ROLES.CUSTOMER, ROLES.ADMIN), validate({ params: orderIdParamsSchema }), verifyPaymentHandler);
=======
router.post('/mock-gateway/payments/:paymentId/action', mockGateway);

router.post('/orders/:orderId/payments', authenticate, authorize(ROLES.CUSTOMER), idempotent('create_payment'), validate({ params: orderIdParamsSchema }), createPayment);
router.get('/orders/:orderId/payment', authenticate, authorize(ROLES.CUSTOMER, ROLES.ADMIN, ROLES.DRIVER), validate({ params: orderIdParamsSchema }), getPayment);
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147

// Customer-only: returns the current OTP for the active stage (derived, not stored as plaintext).
router.get('/orders/:orderId/otp', authenticate, authorize(ROLES.CUSTOMER), validate({ params: orderIdParamsSchema }), getOrderOtp);

router.get('/drivers/me/earnings', authenticate, authorize(ROLES.DRIVER), myEarnings);
router.get('/drivers/me/wallet', authenticate, authorize(ROLES.DRIVER), myWallet);
<<<<<<< HEAD
router.post('/drivers/me/payouts', authenticate, authorize(ROLES.DRIVER), idempotent('driver_payout'), requestPayout);
router.post('/payments/dues/settle', authenticate, authorize(ROLES.CUSTOMER), settleDues);
router.post('/orders/:orderId/rating', authenticate, authorize(ROLES.CUSTOMER), idempotent('order_rating'), validate({ params: orderIdParamsSchema }), submitRating);
router.post('/orders/:orderId/issues', authenticate, authorize(ROLES.CUSTOMER, ROLES.DRIVER), validate({ params: orderIdParamsSchema }), createIssue);
=======
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147

export default router;
